import { describe, expect, it } from 'vitest';

import {
  parseSceneValue,
  SCENE_LIMITS,
  scenePointCount,
  sceneWithinLimits,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  expectPrimitiveOnHalfGrid,
  expectTokenOnHalfGrid,
} from '@tests/support/scene-fixtures';
import {
  BRIDGE_PRIMITIVE_IDS as BP,
  BRIDGE_EXPECTED,
  BRIDGE_GRID,
  BRIDGE_SCENE_NAME,
  buildBridgeOverCanyon,
  buildCampByTheRiver,
  buildCollapsedCorridor,
  buildEastChamber,
  buildHallOfTheDrowned,
  CAMP_EXPECTED,
  CAMP_GRID,
  CAMP_SCENE_NAME,
  CORRIDOR_EXPECTED,
  CORRIDOR_GRID,
  CORRIDOR_SCENE_NAME,
  CAMP_PRIMITIVE_IDS as CP,
  EAST_EXPECTED,
  EAST_GRID,
  EAST_SCENE_NAME,
  EAST_PRIMITIVE_IDS as EP,
  HALL_EXPECTED,
  HALL_GRID,
  HALL_INITIATIVE_SEED,
  HALL_SCENE_NAME,
  HALL_PRIMITIVE_IDS as HP,
  CORRIDOR_PRIMITIVE_IDS as RP,
} from '@tests/support/visual-seed-scenes';

/**
 * ─── LANDMARK: VISUAL SEED SCENES CONTRACT ────────────────────────────────
 * Богатые сцены visual-сидов — не «картинка ради скриншота»: серверный
 * `parseSceneValue` и лимиты обязаны принимать их без снисхождения. Тест
 * держит контракт данных, на который опираются `global-setup.ts` и спеки
 * ТВ/ведения/игрока/редактора: сетки-пресеты, роли и типы примитивов, дырки
 * в воде, скрытые токены, ручные HP, инициативу и ожидания ассертов.
 *
 * Раскладка локации, порталы и `validateSceneLayout` — в соседнем
 * `visual-seed-layout.test.ts`; различия ТВ/ведение и детерминизм — в
 * `visual-seed-variants.test.ts` (лимит 400 строк на unit-тест).
 */

const STAMP = {
  createdAt: '2026-01-10T10:00:00.000Z',
  updatedAt: '2026-01-11T10:00:00.000Z',
  rev: 1,
};

const SCENE_IDS = {
  bridge: 'sc_0000000001',
  camp: 'sc_0000000002',
  hall: 'sc_0000000003',
  corridor: 'sc_0000000004',
  east: 'sc_0000000005',
};
const CHAPTER_ID = 'ch_0000000001';
const LOCATION_ID = 'loc_0000000001';
const PC = { memberId: 'm_0000000001', characterId: 'visualseedpc' };
const NPC_CHARACTER = 'visualseednpc';
const targets = {
  hall: SCENE_IDS.hall,
  corridor: SCENE_IDS.corridor,
  east: SCENE_IDS.east,
};

function buildDisplayScenes() {
  return {
    bridge: buildBridgeOverCanyon({
      id: SCENE_IDS.bridge,
      chapterId: CHAPTER_ID,
      pc: PC,
      npcCharacterId: NPC_CHARACTER,
      ...STAMP,
    }),
    camp: buildCampByTheRiver({ id: SCENE_IDS.camp, ...STAMP }),
    hall: buildHallOfTheDrowned({
      id: SCENE_IDS.hall,
      locationId: LOCATION_ID,
      targets,
      pc: PC,
      npcCharacterId: NPC_CHARACTER,
      round: 2,
      ...STAMP,
    }),
    corridor: buildCollapsedCorridor({
      id: SCENE_IDS.corridor,
      locationId: LOCATION_ID,
      targets,
      ...STAMP,
    }),
    east: buildEastChamber({
      id: SCENE_IDS.east,
      locationId: LOCATION_ID,
      targets,
      withTokens: true,
      ...STAMP,
    }),
  };
}

function parseStrict(scene: SceneRecord): SceneRecord {
  return parseSceneValue(scene, new Set([PC.memberId]), true);
}

const shapes = (scene: SceneRecord): SceneShapePrimitive[] =>
  scene.primitives.filter(
    (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
  );

const byId = (scene: SceneRecord, id: string): ScenePrimitive => {
  const found = scene.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`нет примитива ${id}`);
  return found;
};

/** Все тексты, которые плоская карта рисует: метки, подписи зон и токены. */
function sceneTexts(scene: SceneRecord): string[] {
  return [
    ...scene.primitives.flatMap((primitive) =>
      primitive.kind === 'label'
        ? [primitive.text]
        : primitive.label === undefined
          ? []
          : [primitive.label],
    ),
    ...scene.tokens.map((token) => token.label),
  ];
}

const EXPECTED_TITLES: Record<string, string> = {
  bridge: BRIDGE_SCENE_NAME,
  camp: CAMP_SCENE_NAME,
  hall: HALL_SCENE_NAME,
  corridor: CORRIDOR_SCENE_NAME,
  east: EAST_SCENE_NAME,
};

describe('visual-сиды: сцены проходят строгий разбор и лимиты', () => {
  it('все пять сцен валидны, укладываются в лимиты и держат сетки-пресеты', () => {
    const display = buildDisplayScenes();
    const expectedGrids = {
      bridge: BRIDGE_GRID,
      camp: CAMP_GRID,
      hall: HALL_GRID,
      corridor: CORRIDOR_GRID,
      east: EAST_GRID,
    };
    for (const [key, raw] of Object.entries(display)) {
      const scene = parseStrict(raw);
      expect(scene.name, key).toBe(EXPECTED_TITLES[key]);
      expect(scene.grid, key).toEqual(
        expectedGrids[key as keyof typeof expectedGrids],
      );
      // Демо-сцены ТВ/ведения/локаций показывают фактуры: soft у всех пяти.
      expect(scene.texture, key).toBe('soft');
      expect(sceneWithinLimits(scene), key).toBe(true);
      expect(scene.primitives.length, key).toBeLessThanOrEqual(
        SCENE_LIMITS.primitivesPerScene,
      );
      expect(scene.tokens.length, key).toBeLessThanOrEqual(
        SCENE_LIMITS.tokensPerScene,
      );
      expect(scenePointCount(scene), key).toBeLessThanOrEqual(
        SCENE_LIMITS.totalPointsPerScene,
      );
      // id примитивов/токенов/переходов — Crockford и без повторов.
      for (const primitive of scene.primitives) {
        expect(primitive.id, `${key}: id примитива`).toMatch(
          /^sp_[0-9A-HJKMNP-TV-Z]{10}$/,
        );
      }
      for (const token of scene.tokens) {
        expect(token.id, `${key}: id токена`).toMatch(
          /^tk_[0-9A-HJKMNP-TV-Z]{10}$/,
        );
      }
      for (const portal of scene.portals ?? []) {
        expect(portal.id, `${key}: id перехода`).toMatch(
          /^po_[0-9A-HJKMNP-TV-Z]{10}$/,
        );
      }
      // Старые фигуры и метки — на шаге 0.5; точные arc/path — в сетке.
      for (const primitive of scene.primitives) {
        expectPrimitiveOnHalfGrid(primitive, scene.grid);
      }
      for (const token of scene.tokens) {
        expectTokenOnHalfGrid(token, scene.grid);
      }
    }
  });

  it('роли, типы и подписи покрыты: стены всех форм, дырка в воде, скрытые и HP', () => {
    const display = buildDisplayScenes();
    const bridge = parseStrict(display.bridge);
    const hall = parseStrict(display.hall);
    const camp = parseStrict(display.camp);
    const corridor = parseStrict(display.corridor);
    const east = parseStrict(display.east);

    // Мост: стены polyline/rect/ellipse/polygon (в диораме все объёмные), дверь
    // polyline, вода с дыркой, две опасные зоны, декор и метки.
    const wallKinds = new Set(
      shapes(bridge)
        .filter((shape) => shape.role === 'wall')
        .map((shape) => shape.kind),
    );
    expect(wallKinds).toEqual(
      new Set(['polyline', 'rect', 'ellipse', 'polygon']),
    );
    const water = byId(bridge, BP.water);
    expect(water.kind === 'polygon' && water.holes?.length).toBe(1);
    if (water.kind !== 'polygon') throw new Error('ожидался polygon воды');
    // Остров Bridge: шестиугольная дырка по контуру на 0.5-сетке вместо
    // квадрата 2×2; вода обходит остров, а floor-эллипс под валуном чуть
    // шире дырки и закрывает её края.
    const islandHole = water.holes![0]!;
    expect(islandHole).toEqual([
      { x: 11.5, y: 11.5 },
      { x: 12.5, y: 11.5 },
      { x: 13, y: 12.5 },
      { x: 12.5, y: 13.5 },
      { x: 11.5, y: 13.5 },
      { x: 11, y: 12.5 },
    ]);
    expect(islandHole).toHaveLength(6);
    const islandFloor = byId(bridge, BP.islandFloor);
    if (islandFloor.kind !== 'ellipse') {
      throw new Error('ожидался floor-эллипс острова');
    }
    expect(islandFloor).toMatchObject({
      role: 'floor',
      cx: 12,
      cy: 12.5,
      rx: 1.5,
      ry: 1.5,
    });
    expect(islandFloor.cx - islandFloor.rx).toBeLessThan(
      Math.min(...islandHole.map((point) => point.x)),
    );
    expect(islandFloor.cx + islandFloor.rx).toBeGreaterThan(
      Math.max(...islandHole.map((point) => point.x)),
    );
    expect(islandFloor.cy - islandFloor.ry).toBeLessThan(
      Math.min(...islandHole.map((point) => point.y)),
    );
    expect(islandFloor.cy + islandFloor.ry).toBeGreaterThan(
      Math.max(...islandHole.map((point) => point.y)),
    );
    const bridgeOrder = (id: string) =>
      bridge.primitives.findIndex((primitive) => primitive.id === id);
    expect(bridgeOrder(BP.water)).toBeLessThan(bridgeOrder(BP.islandFloor));
    expect(bridgeOrder(BP.islandFloor)).toBeLessThan(bridgeOrder(BP.rock));
    expect(byId(bridge, BP.westGate)).toMatchObject({
      role: 'door',
      kind: 'polyline',
    });
    expect(byId(bridge, BP.hazardRocks)).toMatchObject({
      role: 'hazard',
      dash: true,
    });
    expect(byId(bridge, BP.hazardCrack)).toMatchObject({
      role: 'hazard',
      kind: 'polyline',
      dash: true,
    });

    // Каждый сид показывает все шесть ролей и хотя бы одну скрытую цель.
    for (const [key, scene] of Object.entries({
      bridge,
      hall,
      camp,
      corridor,
      east,
    })) {
      const roles = new Set(shapes(scene).map((shape) => shape.role));
      expect(roles, `${key}: роли`).toEqual(
        new Set(['floor', 'wall', 'door', 'water', 'hazard', 'decor']),
      );
      expect(
        scene.tokens.some((token) => token.visible === false),
        `${key}: скрытый токен`,
      ).toBe(true);
    }

    // Скрытые токены и ручные HP — ровно те, на которые опираются спеки.
    expect(
      bridge.tokens
        .filter((token) => token.visible)
        .map((token) => token.label),
    ).toEqual([...BRIDGE_EXPECTED.visibleTokenLabels]);
    expect(
      bridge.tokens
        .filter((token) => !token.visible)
        .map((token) => token.label),
    ).toEqual([BRIDGE_EXPECTED.hiddenTokenLabel]);
    expect(byId(bridge, BP.crates)).toMatchObject({
      role: 'decor',
      kind: 'rect',
    });

    // Зал: дайс-остров в воде, алтарь, колонны, скрытый шаман, ручные HP стражи.
    const hallWater = byId(hall, HP.water);
    expect(hallWater.kind === 'polygon' && hallWater.holes?.length).toBe(1);
    expect(byId(hall, HP.altar)).toMatchObject({
      role: 'decor',
      label: 'Altar',
    });
    expect(hall.tokens.filter((token) => token.kind === 'npc')).toHaveLength(1);
    // Инициатива: ход Миры, раунд 2, скрытый шаман в списке мастерской записи.
    expect(hall.initiative).toMatchObject({
      enabled: true,
      round: HALL_INITIATIVE_SEED.round,
      turnTokenId: hall.tokens.find(
        (token) => token.label === HALL_INITIATIVE_SEED.turnLabel,
      )!.id,
      entries: HALL_INITIATIVE_SEED.entries.map((entry) => ({
        tokenId: hall.tokens.find((token) => token.label === entry.label)!.id,
        value: entry.value,
      })),
    });

    // Коридор: обвал-стена polygon, лужа, скрытый послушник и видимый враг.
    expect(byId(corridor, RP.rockfall)).toMatchObject({
      role: 'wall',
      kind: 'polygon',
    });
    expect(byId(corridor, RP.puddle)).toMatchObject({
      role: 'water',
      kind: 'ellipse',
    });
    expect(corridor.tokens.map((token) => token.label)).toEqual([
      ...CORRIDOR_EXPECTED.tokenLabels,
    ]);

    // Восточный зал: купель с островом, святилище, страж и скрытый послушник.
    const eastWater = byId(east, EP.water);
    expect(eastWater.kind === 'polygon' && eastWater.holes?.length).toBe(1);
    expect(east.tokens.map((token) => token.label)).toEqual([
      ...EAST_EXPECTED.tokenLabels,
    ]);
    // Лагерь: река с дыркой, частокол, ворота, палатки и костёр.
    const campWater = byId(camp, CP.water);
    expect(campWater.kind === 'polygon' && campWater.holes?.length).toBe(1);
    expect(byId(camp, CP.northGate)).toMatchObject({
      role: 'door',
      label: 'North gate',
    });
    expect(byId(camp, CP.campfire)).toMatchObject({
      role: 'decor',
      kind: 'ellipse',
    });

    // Подписи зон из ожиданий спеков реально есть на карте (метка, подпись
    // фигуры или токен): иначе ассерт ТВ/галереи искал бы несуществующий текст.
    const zoneExpectations: Array<[SceneRecord, readonly string[]]> = [
      [bridge, BRIDGE_EXPECTED.zoneTexts],
      [camp, CAMP_EXPECTED.zoneTexts],
      [hall, HALL_EXPECTED.zoneTexts],
      [corridor, CORRIDOR_EXPECTED.zoneTexts],
      [east, EAST_EXPECTED.zoneTexts],
    ];
    for (const [scene, expected] of zoneExpectations) {
      const texts = sceneTexts(scene);
      for (const text of expected) {
        expect(texts, `${scene.name}: подпись «${text}»`).toContain(text);
      }
    }
  });
});
