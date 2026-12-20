import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  BIOMES,
  BUILDINGS,
  CLIMATE_EVENTS_BALANCE,
  CROPS,
  RESOURCES,
  SAVE_STORAGE_VERSION,
  TECHNOLOGIES,
  UNITS,
  generateContinent,
  getTileRemainingResources,
} from '@obelisk/shared';
import { loadOtherContinentVillages } from './continentVillages.js';
import {
  aggregateContinentTileMissions,
  aggregateTerritoryTileOverlays,
  getDayNightLightingState,
  getDepletionStage,
  getSpriteFrame,
  isExtractionBuildingDepleted,
  resolveBuildingSpriteKey,
  resolveExcavationSpriteKey,
  resolveForestSpriteKey,
  resolveNightTerrainKey,
} from './spriteAtlas.js';
import { SPRITE_SHEETS } from './spriteManifest.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SPRITE_DIR = path.resolve(__dirname, '../../public/sprites');

describe('Sprite Atlases, PNG Integrity & Stackable Tile Overlays', () => {
  it('generates valid PNG files matching SPRITE_SHEETS dimensions and full data registry coverage', () => {
    const pngMagic = [137, 80, 78, 71, 13, 10, 26, 10];

    for (const [sheetName, meta] of Object.entries(SPRITE_SHEETS)) {
      const filePath = path.join(SPRITE_DIR, `${sheetName}.png`);
      expect(fs.existsSync(filePath)).toBe(true);
      const buf = fs.readFileSync(filePath);
      expect(Array.from(buf.subarray(0, 8))).toEqual(pngMagic);
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const ihdrW = view.getUint32(16, false);
      const ihdrH = view.getUint32(20, false);
      expect(ihdrW).toBe(meta.width);
      expect(ihdrH).toBe(meta.height);
    }

    expect([SPRITE_SHEETS.buildings.cellW, SPRITE_SHEETS.buildings.cellH]).toEqual([48, 48]);
    expect([SPRITE_SHEETS.terrain.cellW, SPRITE_SHEETS.terrain.cellH]).toEqual([48, 48]);
    expect([SPRITE_SHEETS.items.cellW, SPRITE_SHEETS.items.cellH]).toEqual([32, 32]);
    expect([SPRITE_SHEETS.units.cellW, SPRITE_SHEETS.units.cellH]).toEqual([32, 32]);
    expect([SPRITE_SHEETS.overlays.cellW, SPRITE_SHEETS.overlays.cellH]).toEqual([16, 16]);

    // All 30 buildings x all tiers + 9 extra states
    for (const b of Object.values(BUILDINGS)) {
      for (const tier of Object.keys(b.tiers || {})) {
        expect(getSpriteFrame('buildings', `${b.id}_t${tier}`)).not.toBeNull();
      }
    }
    for (const stateKey of [
      'constructing',
      'crop_field_empty',
      'crop_field_growing',
      'crop_field_ready',
      'crop_field_withered',
      'orchard_empty',
      'orchard_growing',
      'orchard_ready',
      'orchard_withered',
    ]) {
      expect(getSpriteFrame('buildings', stateKey)).not.toBeNull();
    }

    // All 9 biomes + waters + forests + fog + POIs + wall tiers
    for (const biomeId of Object.keys(BIOMES)) {
      expect(getSpriteFrame('terrain', biomeId)).not.toBeNull();
    }
    for (const key of [
      'lake',
      'river',
      'spring',
      'ground_temperate_forest',
      'ground_taiga',
      'ground_tropical_forest',
      'forest_temperate',
      'forest_temperate_med',
      'forest_temperate_low',
      'forest_temperate_zero',
      'forest_taiga',
      'forest_taiga_med',
      'forest_taiga_low',
      'forest_taiga_zero',
      'forest_tropical',
      'forest_tropical_med',
      'forest_tropical_low',
      'forest_tropical_zero',
      'quarry_tile_full',
      'quarry_tile_med',
      'quarry_tile_low',
      'quarry_tile_zero',
      'mine_tile_full',
      'mine_tile_med',
      'mine_tile_low',
      'mine_tile_zero',
      'clay_tile_full',
      'clay_tile_med',
      'clay_tile_low',
      'clay_tile_zero',
      'fog',
      'obelisk',
      'ruin',
      'capital',
      'village',
      'colony',
      'abandoned',
      'neutral_village',
      'ally_village',
      'enemy_village',
      'wall_edge_t2',
      'wall_edge_t3',
      'wall_edge_t4',
      'wall_edge_t5',
    ]) {
      expect(getSpriteFrame('terrain', key)).not.toBeNull();
    }

    // All 105 resources + Water Jar UI icon
    for (const resId of Object.keys(RESOURCES)) {
      expect(getSpriteFrame('items', resId)).not.toBeNull();
    }
    expect(getSpriteFrame('items', 'water')).not.toBeNull();

    // All 15 units
    for (const unitId of Object.keys(UNITS)) {
      expect(getSpriteFrame('units', unitId)).not.toBeNull();
    }

    // Actions, statuses, missions, 7 climate events, and all 73 technologies
    for (const overlayKey of [
      'action_gather',
      'action_hunt',
      'action_team',
      'action_water',
      'action_prospect',
      'action_build',
      'status_ready',
      'status_withered',
      'status_damaged',
      'status_crafting',
      'status_depleted',
      'mission_explore',
      'mission_obelisk',
      'mission_colonize',
      'mission_conquer',
      'mission_convoy',
      'mission_support',
      'mission_support_return',
    ]) {
      expect(getSpriteFrame('overlays', overlayKey)).not.toBeNull();
    }
    for (const ev of [
      ...(CLIMATE_EVENTS_BALANCE?.continental || []),
      ...(CLIMATE_EVENTS_BALANCE?.regional || []),
    ]) {
      expect(getSpriteFrame('overlays', `climate_${ev.id}`)).not.toBeNull();
    }
    for (const techId of Object.keys(TECHNOLOGIES)) {
      expect(getSpriteFrame('overlays', `tech_${techId}`)).not.toBeNull();
    }
  });

  it('stacks independent Territory actions & plot/building status overlays cleanly', () => {
    const badges = aggregateTerritoryTileOverlays({
      x: 10,
      y: 11,
      activeTasks: [
        { id: '1', kind: 'unit_action', action: 'gather', teamType: 'gatherer', x: 10, y: 11 },
        { id: '2', kind: 'unit_action', action: 'gather', teamType: 'gatherer', x: 10, y: 11 },
        { id: '3', kind: 'unit_action', action: 'hunt', teamType: 'hunter', x: 10, y: 11 },
        { id: '4', kind: 'unit_action', action: 'collect_water', teamType: 'gatherer', x: 10, y: 11 },
        { id: '5', kind: 'prospect', x: 10, y: 11 },
        { id: '6', kind: 'unit_action', action: 'gather', x: 9, y: 9 }, // different tile ignored
      ],
    });

    expect(badges.map((b) => [b.kind, b.count])).toEqual([
      ['action_gather', 2],
      ['action_hunt', 1],
      ['action_water', 1],
      ['action_prospect', 1],
    ]);

    const building = { instanceId: 'cf-1', buildingId: 'crop_field', x: 12, y: 11, tier: 4, status: 'active', condition: 45 };
    const tileDetail = { cropPlot: { cropId: 'grain', plantedSlots: 10, pausedByClimate: false } };
    expect(resolveBuildingSpriteKey(building, tileDetail)).toBe('crop_field_grain');
    // Paused plots keep their planted crop sprite and surface the status_paused overlay badge
    expect(
      resolveBuildingSpriteKey(building, {
        cropPlot: { cropId: 'grain', plantedSlots: 10, status: 'paused' },
      }),
    ).toBe('crop_field_grain');
    expect(
      resolveBuildingSpriteKey(building, {
        cropPlot: { cropId: 'melon', plantedSlots: 6, status: 'producing' },
      }),
    ).toBe('crop_field_melon');
    expect(
      resolveBuildingSpriteKey(
        { instanceId: 'oc-p', buildingId: 'orchard', tier: 2, status: 'active' },
        { orchardPlot: { treeId: 'apple_tree', plantedSlots: 4, status: 'paused' } },
      ),
    ).toBe('orchard_ready');
    const pausedBadges = aggregateTerritoryTileOverlays({
      x: 12,
      y: 11,
      building,
      tileDetail: { cropPlot: { cropId: 'grain', plantedSlots: 10, status: 'paused', pausedByClimate: true } },
    });
    expect(pausedBadges.map((b) => b.kind)).toContain('status_paused');
    expect(pausedBadges.map((b) => b.kind)).not.toContain('status_withered');

    // All 10 crop sprites, status_paused badge, and _night terrain/forest frames exist in atlas
    for (const cropId of Object.keys(CROPS)) {
      expect(getSpriteFrame('buildings', `crop_field_${cropId}`)).not.toBeNull();
    }
    expect(getSpriteFrame('overlays', 'status_paused')).not.toBeNull();
    for (const biomeId of Object.keys(BIOMES)) {
      expect(getSpriteFrame('terrain', `${biomeId}_night`)).not.toBeNull();
    }
    for (const waterId of ['lake', 'river', 'spring']) {
      expect(getSpriteFrame('terrain', `${waterId}_night`)).not.toBeNull();
    }
    for (const forestKey of ['forest_temperate', 'forest_taiga', 'forest_tropical']) {
      expect(getSpriteFrame('terrain', `${forestKey}_night`)).not.toBeNull();
      for (const stage of ['med', 'low', 'zero']) {
        expect(getSpriteFrame('terrain', `${forestKey}_${stage}_night`)).not.toBeNull();
      }
    }

    // DN3 hourly lighting curve & night terrain key resolution
    expect(getDayNightLightingState({ hourOfDay: 12 })).toMatchObject({
      label: 'Day',
      useNightTerrain: false,
      tintColor: null,
      glowStrength: 0,
    });
    expect(getDayNightLightingState({ hourOfDay: 6 }).label).toBe('Dawn');
    expect(getDayNightLightingState({ hourOfDay: 6 }).useNightTerrain).toBe(false);
    expect(getDayNightLightingState({ hourOfDay: 18 }).useNightTerrain).toBe(true);
    expect(getDayNightLightingState({ hourOfDay: 0 })).toMatchObject({
      label: 'Night',
      useNightTerrain: true,
      glowStrength: 1,
    });
    expect(resolveNightTerrainKey('grassland', true)).toBe('grassland_night');
    expect(resolveNightTerrainKey('grassland', false)).toBe('grassland');
    expect(resolveNightTerrainKey('nonexistent_tile', true)).toBe('nonexistent_tile');
    expect(
      resolveBuildingSpriteKey(
        { instanceId: 'gh-1', buildingId: 'greenhouse', tier: 4, status: 'active' },
        { cropPlot: { cropId: 'grain', plantedSlots: 10 } },
      ),
    ).toBe('greenhouse_t4');
    expect(
      resolveBuildingSpriteKey(
        { instanceId: 'gh-2', buildingId: 'greenhouse', tier: 5, status: 'active' },
        {},
      ),
    ).toBe('greenhouse_t5');
    expect(SPRITE_SHEETS.overlays.frames.status_rats).toBeDefined();
    expect(resolveBuildingSpriteKey({ instanceId: 'cf-2', buildingId: 'crop_field', tier: 2, status: 'active' })).toBe('crop_field_empty');
    expect(resolveBuildingSpriteKey({ instanceId: 'cf-3', buildingId: 'crop_field', tier: 2, status: 'active' }, {})).toBe('crop_field_empty');
    expect(resolveBuildingSpriteKey({ instanceId: 'oc-1', buildingId: 'orchard', tier: 2, status: 'active' })).toBe('orchard_empty');
    expect(resolveBuildingSpriteKey({ instanceId: 'oc-2', buildingId: 'orchard', tier: 2, status: 'active' }, { orchardPlot: { survivingSlots: 0 } })).toBe('orchard_empty');

    const bldBadges = aggregateTerritoryTileOverlays({
      x: 12,
      y: 11,
      building,
      tileDetail,
      activeTasks: [{ id: 'c-1', kind: 'craft', craftState: 'active', buildingInstanceId: 'cf-1' }],
    });
    expect(bldBadges.map((b) => b.kind)).toEqual([
      'status_crafting',
      'status_damaged',
      'status_ready',
    ]);
  });

  it('stacks concurrent Continent expedition, convoy & support missions on target tiles', () => {
    const missions = aggregateContinentTileMissions({
      x: 40,
      y: 25,
      activeTasks: [
        { id: 'e1', kind: 'expedition', missionType: 'obelisk', toX: 40, toY: 25 },
        { id: 'e2', kind: 'expedition', missionType: 'send_resources', toX: 40, toY: 25 },
        { id: 'e3', kind: 'expedition', missionType: 'support', toX: 40, toY: 25 },
        { id: 'e4', kind: 'expedition', missionType: 'support', toX: 40, toY: 25 },
      ],
    });

    expect(missions.map((m) => [m.kind, m.count])).toEqual([
      ['mission_obelisk', 1],
      ['mission_convoy', 1],
      ['mission_support', 2],
    ]);
  });

  it('gives all 112 item sprites in items.png a distinct pixel signature', () => {
    const buf = fs.readFileSync(path.join(SPRITE_DIR, 'items.png'));
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const idatChunks = [];
    let offset = 8;
    while (offset < buf.length) {
      const len = buf.readUInt32BE(offset);
      const type = buf.toString('ascii', offset + 4, offset + 8);
      if (type === 'IDAT') {
        idatChunks.push(buf.subarray(offset + 8, offset + 8 + len));
      }
      offset += 12 + len;
    }

    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const { cellW, cellH, frames } = SPRITE_SHEETS.items;
    const stride = 1 + width * 4;
    const pixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      expect(raw[y * stride]).toBe(0);
      raw.copy(pixels, y * width * 4, y * stride + 1, (y + 1) * stride);
    }

    const signatures = new Map();
    const entries = Object.entries(frames);
    expect(entries.length).toBe(112);

    for (const [key, [col, row]] of entries) {
      const hash = crypto.createHash('sha256');
      for (let py = 0; py < cellH; py += 1) {
        const rowStart = ((row * cellH + py) * width + col * cellW) * 4;
        hash.update(pixels.subarray(rowStart, rowStart + cellW * 4));
      }
      const sig = hash.digest('hex');
      expect(signatures.has(sig), `Duplicate sprite pixels for ${key} and ${signatures.get(sig)}`).toBe(false);
      signatures.set(sig, key);
    }

    expect(signatures.size).toBe(112);
  });

  it('loads saved neutral/ally/enemy Continent settlements while filtering invalid or excluded tiles', () => {
    const seed = 'test-villages';
    const continent = generateContinent(seed, { size: 30 });
    const buildableTiles = continent.tiles.filter((t) => t.buildable && !t.isObelisk && !t.isRuin);
    const waterOrBlockedTile = continent.tiles.find((t) => !t.buildable) ?? null;
    const specialTile = continent.tiles.find((t) => t.isObelisk || t.isRuin) ?? null;

    expect(buildableTiles.length).toBeGreaterThanOrEqual(7);
    const [ownedTile, abandonedTile, coordA, coordB, legacyOnlineTile, abandonedStateTile, wrongModeTile] =
      buildableTiles;

    const createMockStorage = (entries) => {
      const keys = Object.keys(entries);
      return {
        get length() {
          return keys.length;
        },
        key: (idx) => keys[idx] ?? null,
        getItem: (k) => (Object.prototype.hasOwnProperty.call(entries, k) ? entries[k] : null),
      };
    };

    const sbxPrefix = `obelisk_sandbox_village_${SAVE_STORAGE_VERSION}_${seed}`;
    const sandboxStorage = createMockStorage({
      [`${sbxPrefix}_${ownedTile.x}_${ownedTile.y}`]: JSON.stringify({
        buildings: [{ buildingId: 'main', tier: 3 }],
      }),
      [`${sbxPrefix}_${abandonedTile.x}_${abandonedTile.y}`]: JSON.stringify({
        buildings: [{ buildingId: 'main', tier: 2 }],
      }),
      [`${sbxPrefix}_${coordA.x}_${coordA.y}`]: JSON.stringify({
        buildings: [{ buildingId: 'main', tier: 4 }],
        isCapital: true,
      }),
      [`${sbxPrefix}_${coordB.x}_${coordB.y}`]: JSON.stringify({
        relation: 'ally',
        buildings: [{ buildingId: 'main', tier: 2 }],
      }),
      [`${sbxPrefix}_${abandonedStateTile.x}_${abandonedStateTile.y}`]: JSON.stringify({
        isAbandoned: true,
        buildings: [{ buildingId: 'main', tier: 5 }],
      }),
      [`${sbxPrefix}_99_99`]: JSON.stringify({ buildings: [{ buildingId: 'main', tier: 1 }] }),
      [`${sbxPrefix}_${coordA.x}_${coordA.y}_bad`]: '{not-json',
      [`${sbxPrefix}_${wrongModeTile.x}_${wrongModeTile.y}_corrupt`]: '{bad',
      [`obelisk_sandbox_village_${SAVE_STORAGE_VERSION}_other-seed_${wrongModeTile.x}_${wrongModeTile.y}`]:
        JSON.stringify({ buildings: [{ buildingId: 'main', tier: 2 }] }),
      [`obelisk_online_village_${SAVE_STORAGE_VERSION}_${seed}_${wrongModeTile.x}_${wrongModeTile.y}`]:
        JSON.stringify({ buildings: [{ buildingId: 'main', tier: 2 }] }),
      ...(waterOrBlockedTile
        ? {
            [`${sbxPrefix}_${waterOrBlockedTile.x}_${waterOrBlockedTile.y}`]: JSON.stringify({
              buildings: [{ buildingId: 'main', tier: 1 }],
            }),
          }
        : {}),
      ...(specialTile
        ? {
            [`${sbxPrefix}_${specialTile.x}_${specialTile.y}`]: JSON.stringify({
              buildings: [{ buildingId: 'main', tier: 1 }],
            }),
          }
        : {}),
    });

    const sandboxVillages = loadOtherContinentVillages({
      mode: 'sandbox',
      seed,
      continent,
      ownedTerritories: [{ x: ownedTile.x, y: ownedTile.y }],
      abandonedCoords: [{ x: abandonedTile.x, y: abandonedTile.y }],
      storage: sandboxStorage,
    });

    const expectedSandbox = [
      { x: coordA.x, y: coordA.y, relation: 'neutral', mainTier: 4, isCapital: true, ownerUsername: 'Legacy' },
      { x: coordB.x, y: coordB.y, relation: 'ally', mainTier: 2, isCapital: false, ownerUsername: 'Legacy' },
    ].sort((a, b) => a.y - b.y || a.x - b.x);
    expect(sandboxVillages).toEqual(expectedSandbox);

    const onlPrefix = `obelisk_online_village_${SAVE_STORAGE_VERSION}_${seed}`;
    const onlineStorage = createMockStorage({
      [`obelisk_online_village_${SAVE_STORAGE_VERSION}`]: JSON.stringify({
        seed,
        spawnKey: `${legacyOnlineTile.x},${legacyOnlineTile.y}`,
        buildings: [{ buildingId: 'main', tier: 5 }],
        diplomacyRelation: 'enemy',
      }),
      [`${onlPrefix}_${coordA.x}_${coordA.y}`]: JSON.stringify({
        buildings: [{ buildingId: 'main', tier: 3 }],
      }),
      [`obelisk_online_u_Marco_village_${SAVE_STORAGE_VERSION}_${seed}_${coordB.x}_${coordB.y}`]:
        JSON.stringify({
          ownerUsername: 'Marco',
          buildings: [{ buildingId: 'main', tier: 2 }],
        }),
    });

    const onlineVillages = loadOtherContinentVillages({
      mode: 'online',
      seed,
      continent,
      ownedTerritories: [],
      abandonedCoords: [],
      storage: onlineStorage,
    });

    const expectedOnline = [
      { x: legacyOnlineTile.x, y: legacyOnlineTile.y, relation: 'enemy', mainTier: 5, isCapital: false, ownerUsername: 'Legacy' },
      { x: coordA.x, y: coordA.y, relation: 'neutral', mainTier: 3, isCapital: false, ownerUsername: 'Legacy' },
      { x: coordB.x, y: coordB.y, relation: 'neutral', mainTier: 2, isCapital: false, ownerUsername: 'Marco' },
    ].sort((a, b) => a.y - b.y || a.x - b.x);
    expect(onlineVillages).toEqual(expectedOnline);
  });

  it('flags extraction buildings with status_depleted once all AoE deposits reach 0', () => {
    const territory = {
      size: 5,
      tiles: Array.from({ length: 25 }, (_, idx) => ({
        x: idx % 5,
        y: Math.floor(idx / 5),
        buildable: true,
        isWater: false,
        forestDensity: 0.75,
        ores: { native_copper: 0.5, hematite: 0.25 },
      })),
    };

    const timber = { instanceId: 'tc-1', buildingId: 'timber_camp', x: 2, y: 2, tier: 2, status: 'active' };
    const quarry = { instanceId: 'q-1', buildingId: 'quarry', x: 2, y: 2, tier: 2, status: 'active' };
    const clay = { instanceId: 'cp-1', buildingId: 'clay_pit', x: 2, y: 2, tier: 2, status: 'active' };
    const mine = { instanceId: 'm-1', buildingId: 'mine', x: 2, y: 2, tier: 2, status: 'active' };

    expect(isExtractionBuildingDepleted(timber, territory, {})).toBe(false);
    expect(isExtractionBuildingDepleted(quarry, territory, {})).toBe(false);
    expect(isExtractionBuildingDepleted(clay, territory, {})).toBe(false);
    expect(isExtractionBuildingDepleted(mine, territory, {})).toBe(false);

    const aoeZeroDetails = {};
    for (const [x, y] of [
      [2, 2],
      [2, 1],
      [2, 3],
      [1, 2],
      [3, 2],
    ]) {
      aoeZeroDetails[`${x},${y}`] = {
        forestLeft: 0,
        stoneLeft: 0,
        clayLeft: 0,
        oreLeft: { native_copper: 0, hematite: 0 },
      };
    }

    expect(isExtractionBuildingDepleted(timber, territory, aoeZeroDetails)).toBe(true);
    expect(isExtractionBuildingDepleted(quarry, territory, aoeZeroDetails)).toBe(true);
    expect(isExtractionBuildingDepleted(clay, territory, aoeZeroDetails)).toBe(true);
    expect(isExtractionBuildingDepleted(mine, territory, aoeZeroDetails)).toBe(true);

    // Partial depletion in 5-tile AoE should remain non-depleted until all AoE tiles hit 0
    const partialDetails = {
      ...aoeZeroDetails,
      '2,2': { forestLeft: 0, stoneLeft: 1, clayLeft: 0, oreLeft: { native_copper: 0, hematite: 0 } },
    };
    expect(isExtractionBuildingDepleted(quarry, territory, partialDetails)).toBe(false);

    const depletedBadges = aggregateTerritoryTileOverlays({
      x: 2,
      y: 2,
      building: mine,
      territory,
      tileDetails: aoeZeroDetails,
      activeTasks: [],
    });
    expect(depletedBadges.map((b) => b.kind)).toContain('status_depleted');

    const activeBadges = aggregateTerritoryTileOverlays({
      x: 2,
      y: 2,
      building: mine,
      territory,
      tileDetails: {},
      activeTasks: [],
    });
    expect(activeBadges.map((b) => b.kind)).not.toContain('status_depleted');
  });

  it('resolves 4-stage Forest and worked-only Quarry/Mine/Clay tile depletion sprite keys', () => {
    expect(getDepletionStage(100, 100)).toBe('full');
    expect(getDepletionStage(67, 100)).toBe('full');
    expect(getDepletionStage(66, 100)).toBe('med');
    expect(getDepletionStage(34, 100)).toBe('med');
    expect(getDepletionStage(33, 100)).toBe('low');
    expect(getDepletionStage(1, 100)).toBe('low');
    expect(getDepletionStage(0, 100)).toBe('zero');

    const forestTile = { buildable: true, isWater: false, forestDensity: 0.75, ores: { hematite: 0.5 } };
    const { woodMax } = getTileRemainingResources(forestTile);
    expect(resolveForestSpriteKey('temperate_forest', forestTile, null)).toBe('forest_temperate');
    expect(resolveForestSpriteKey('taiga', forestTile, { forestLeft: Math.round(woodMax * 0.5) })).toBe(
      'forest_taiga_med',
    );
    expect(
      resolveForestSpriteKey('tropical_forest', forestTile, { forestLeft: Math.round(woodMax * 0.2) }),
    ).toBe('forest_tropical_low');
    expect(resolveForestSpriteKey('temperate_forest', forestTile, { forestLeft: 0 })).toBe(
      'forest_temperate_zero',
    );
    expect(
      resolveForestSpriteKey('temperate_forest', { buildable: true, isWater: false, forestDensity: 0.2 }),
    ).toBeNull();
    expect(
      resolveForestSpriteKey('temperate_forest', { buildable: false, isWater: true, forestDensity: 0.9 }),
    ).toBeNull();

    // Option A: unworked tiles return null so bare land & unprospected ores stay hidden
    const oreLandTile = { buildable: true, isWater: false, forestDensity: 0.1, ores: { native_copper: 0.5 } };
    const { stoneMax, clayMax, totalOreMax } = getTileRemainingResources(oreLandTile);
    expect(resolveExcavationSpriteKey(oreLandTile, null)).toBeNull();
    expect(resolveExcavationSpriteKey(oreLandTile, {})).toBeNull();

    expect(resolveExcavationSpriteKey(oreLandTile, { stoneLeft: stoneMax })).toBe('quarry_tile_full');
    expect(resolveExcavationSpriteKey(oreLandTile, { clayLeft: Math.round(clayMax * 0.5) })).toBe(
      'clay_tile_med',
    );
    expect(
      resolveExcavationSpriteKey(oreLandTile, { oreLeft: { native_copper: Math.round(totalOreMax * 0.2) } }),
    ).toBe('mine_tile_low');
    expect(resolveExcavationSpriteKey(oreLandTile, { oreLeft: { native_copper: 0 } })).toBe(
      'mine_tile_zero',
    );

    // Multiple worked deposits pick the lowest remaining ratio (mine > clay > quarry on ties)
    expect(
      resolveExcavationSpriteKey(oreLandTile, {
        stoneLeft: Math.round(stoneMax * 0.2),
        clayLeft: Math.round(clayMax * 0.5),
        oreLeft: { native_copper: Math.round(totalOreMax * 0.5) },
      }),
    ).toBe('quarry_tile_low');
    expect(
      resolveExcavationSpriteKey(oreLandTile, {
        stoneLeft: Math.round(stoneMax * 0.5),
        clayLeft: Math.round(clayMax * 0.5),
        oreLeft: { native_copper: Math.round(totalOreMax * 0.5) },
      }),
    ).toBe('mine_tile_med');

    // Option E1: extractor-specific AoE overlays show ONLY the selected extractor's layer
    expect(resolveExcavationSpriteKey(oreLandTile, null, 'quarry')).toBe('quarry_tile_full');
    expect(resolveExcavationSpriteKey(oreLandTile, null, 'clay_pit')).toBe('clay_tile_full');
    expect(resolveExcavationSpriteKey(oreLandTile, null, 'mine')).toBe('mine_tile_full');
    expect(
      resolveExcavationSpriteKey(
        oreLandTile,
        { stoneLeft: Math.round(stoneMax * 0.2), clayLeft: clayMax },
        'clay_pit',
      ),
    ).toBe('clay_tile_full');
    expect(
      resolveExcavationSpriteKey(
        { buildable: true, isWater: false, forestDensity: 0.1, ores: {} },
        null,
        'mine',
      ),
    ).toBeNull();
  });
});
