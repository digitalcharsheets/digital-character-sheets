import { describe, expect, it } from 'vitest';

import {
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  scenePointCount,
  sceneWithinLimits,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  TEXTURE_IDS as ID,
  TEXTURE_BACKGROUND,
  TEXTURE_EXPECTED,
  TEXTURE_GRID,
  TEXTURE_GROUP_ID,
  TEXTURE_GROUP_MATRIX,
  TEXTURE_INITIATIVE,
  TEXTURE_LOCATION_ID,
  TEXTURE_MATRIX_FLOOR_MATRIX,
  TEXTURE_MATRIX_WALL_MATRIX,
  TEXTURE_MATRIX_WATER_MATRIX,
  TEXTURE_NEIGHBOR_GRID,
  TEXTURE_NEIGHBOR_ID,
  TEXTURE_NEIGHBOR_NAME,
  TEXTURE_NEIGHBOR_PATCH,
  TEXTURE_NEIGHBOR_RECORD,
  TEXTURE_PORTAL_ID,
  TEXTURE_PORTAL_LABEL,
  TEXTURE_PORTAL_POINT,
  TEXTURE_PRIMITIVES,
  TEXTURE_SCENE_NAME,
  TEXTURE_SHOWCASE_ID,
  TEXTURE_SHOWCASE_PATCH,
  TEXTURE_SHOWCASE_RECORD,
  TEXTURE_TOKENS,
  texturePatch,
  TEXTURE_TOKEN_IDS as TK,
} from '@tests/support/scene-texture';

/**
 * ─── LANDMARK: TEXTURE FIXTURE CONTRACT ───────────────────────────────────
 * Фикстура «Texture showcase» — не только данные для скриншотов ТВ/игрока:
 * strict v9 и лимиты должны принимать её без снисхождения. Здесь — схема,
 * PATCH-варианты `off`/`soft`/`strong`, соседняя сцена, matrix-фигуры и
 * группа, токены/инициатива и согласованность ожиданий; геометрия ролей,
 * дырки и портал в локации — в `scene-texture-geometry.test.ts`.
 */

const parsed = parseSceneValue(TEXTURE_SHOWCASE_RECORD, new Set(), true);
const neighbor = parseSceneValue(TEXTURE_NEIGHBOR_RECORD, new Set(), true);
const byId = (id: string): ScenePrimitive => {
  const found = parsed.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`нет примитива ${id}`);
  return found;
};

/** Все тексты, которые плоская карта рисует: метки, подписи зон и токены. */
function collectSceneTexts(scene: SceneRecord): string[] {
  const texts: string[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') texts.push(primitive.text);
    else if (primitive.label !== undefined) texts.push(primitive.label);
  }
  for (const token of scene.tokens) texts.push(token.label);
  return texts;
}

describe('фикстура «Texture showcase»: схема, лимиты и PATCH', () => {
  it('проходит строгий parseSceneValue и укладывается в лимиты', () => {
    expect(parsed).toMatchObject({
      v: 10,
      id: TEXTURE_SHOWCASE_ID,
      name: TEXTURE_SCENE_NAME,
      background: 'paper',
      texture: 'soft',
      visibleToPlayers: true,
      locationId: TEXTURE_LOCATION_ID,
    });
    expect(parsed.grid).toEqual({ cols: 16, rows: 12, unit: 'm', size: 1 });
    expect(parsed.primitives).toHaveLength(TEXTURE_PRIMITIVES.length);
    expect(parsed.tokens).toHaveLength(TEXTURE_TOKENS.length);
    expect(scenePointCount(parsed)).toBe(67);
    expect(sceneWithinLimits(parsed)).toBe(true);
    expect(scenePointCount(parsed)).toBeLessThanOrEqual(
      SCENE_LIMITS.totalPointsPerScene,
    );
    expect(parsed.primitives.length).toBeLessThanOrEqual(
      SCENE_LIMITS.primitivesPerScene,
    );
    expect(parsed.tokens.length).toBeLessThanOrEqual(
      SCENE_LIMITS.tokensPerScene,
    );
    expect(TEXTURE_BACKGROUND).toBe('paper');
    expect(TEXTURE_EXPECTED).toMatchObject({
      unit: 'm',
      cellSize: 1,
      gridCols: 16,
      gridRows: 12,
      defaultTexture: 'soft',
    });
  });

  it('PATCH переключает фактуру и сохраняет токены, инициативу и портал', () => {
    const body = JSON.parse(
      JSON.stringify(texturePatch('strong', TEXTURE_NEIGHBOR_ID)),
    ) as Record<string, unknown>;
    const patch = parseScenePatch(body, TEXTURE_GRID);
    expect(patch).toMatchObject({
      name: TEXTURE_SCENE_NAME,
      grid: TEXTURE_GRID,
      background: 'paper',
      texture: 'strong',
      visibleToPlayers: true,
    });
    expect(patch.primitives).toEqual(parsed.primitives);
    expect(patch.tokens).toEqual(parsed.tokens);
    expect(patch.initiative).toEqual(parsed.initiative);
    expect(patch.portals).toEqual(parsed.portals);
    expect(patch.portals).toMatchObject([
      {
        id: TEXTURE_PORTAL_ID,
        targetSceneId: TEXTURE_NEIGHBOR_ID,
        x: TEXTURE_PORTAL_POINT.x,
        y: TEXTURE_PORTAL_POINT.y,
        label: TEXTURE_PORTAL_LABEL,
      },
    ]);

    // База — soft; без цели портал не добавляется, чтобы PATCH не нёс
    // несуществующую ссылку до размещения сцены в локации.
    expect(TEXTURE_SHOWCASE_PATCH).toMatchObject({
      texture: 'soft',
      visibleToPlayers: true,
    });
    expect(texturePatch('off')).toMatchObject({ texture: 'off' });
    expect(texturePatch('off').portals).toBeUndefined();
    expect(TEXTURE_SHOWCASE_PATCH.portals).toBeUndefined();

    for (const texture of ['off', 'soft', 'strong'] as const) {
      const variant = parseScenePatch(
        JSON.parse(JSON.stringify(texturePatch(texture))) as Record<
          string,
          unknown
        >,
        TEXTURE_GRID,
      );
      expect(variant.texture, texture).toBe(texture);
      // Запись с любой фактурой тоже проходит strict v9: фактура не меняет
      // геометрию, токены и инициативу.
      const record = parseSceneValue(
        { ...TEXTURE_SHOWCASE_RECORD, texture },
        new Set(),
        true,
      );
      expect(record.texture, texture).toBe(texture);
      expect(record.primitives, texture).toEqual(parsed.primitives);
    }
  });

  it('соседняя сцена минимальна: пол, вода, метка, без токенов и порталов', () => {
    expect(neighbor).toMatchObject({
      v: 10,
      id: TEXTURE_NEIGHBOR_ID,
      name: TEXTURE_NEIGHBOR_NAME,
      background: 'paper',
      texture: 'soft',
      visibleToPlayers: true,
      locationId: TEXTURE_LOCATION_ID,
      tokens: [],
    });
    expect(neighbor.grid).toEqual(TEXTURE_NEIGHBOR_GRID);
    expect(neighbor.primitives.map((primitive) => primitive.kind)).toEqual([
      'rect',
      'ellipse',
      'label',
    ]);
    expect(neighbor.primitives.map((primitive) => primitive.id)).toEqual([
      ID.neighborFloor,
      ID.neighborWater,
      ID.neighborTitle,
    ]);
    expect(neighbor.portals).toBeUndefined();
    expect(neighbor.initiative).toBeUndefined();

    const patch = parseScenePatch(
      JSON.parse(JSON.stringify(TEXTURE_NEIGHBOR_PATCH)) as Record<
        string,
        unknown
      >,
      TEXTURE_NEIGHBOR_GRID,
    );
    expect(patch).toMatchObject({
      name: TEXTURE_NEIGHBOR_NAME,
      texture: 'soft',
      visibleToPlayers: true,
    });
    expect(patch.primitives).toEqual(neighbor.primitives);
    expect(patch.tokens).toBeUndefined();
  });
});

describe('фикстура «Texture showcase»: matrix-фигуры и группа', () => {
  it('matrix-фигуры и полная группа: общая матрица и один groupId', () => {
    expect(byId(ID.matrixFloor)).toMatchObject({
      kind: 'rect',
      role: 'floor',
      matrix: TEXTURE_MATRIX_FLOOR_MATRIX,
    });
    expect(byId(ID.matrixWater)).toMatchObject({
      kind: 'ellipse',
      role: 'water',
      matrix: TEXTURE_MATRIX_WATER_MATRIX,
    });
    expect(byId(ID.matrixWall)).toMatchObject({
      kind: 'rect',
      role: 'wall',
      matrix: TEXTURE_MATRIX_WALL_MATRIX,
    });
    // Матрицы не identity и различаются между собой: иначе проверка «фактура
    // в мире, а не вдоль фигуры» ничего бы не доказывала.
    const matrices = [
      TEXTURE_MATRIX_FLOOR_MATRIX,
      TEXTURE_MATRIX_WATER_MATRIX,
      TEXTURE_MATRIX_WALL_MATRIX,
    ];
    expect(new Set(matrices.map((matrix) => matrix.join(','))).size).toBe(3);
    for (const matrix of matrices) {
      expect(matrix.slice(0, 4)).not.toEqual([1, 0, 0, 1]);
    }

    const group = parsed.primitives.filter(
      (primitive) => primitive.groupId === TEXTURE_GROUP_ID,
    );
    expect(group.map((primitive) => primitive.id)).toEqual([
      ID.groupRect,
      ID.groupArc,
      ID.groupLabel,
    ]);
    expect(group.map((primitive) => primitive.kind)).toEqual([
      'rect',
      'arc',
      'label',
    ]);
    for (const primitive of group) {
      expect(primitive.groupId).toBe(TEXTURE_GROUP_ID);
      expect(primitive.matrix).toEqual(TEXTURE_GROUP_MATRIX);
    }
    // Группа не единственная matrix-фигура: в неё входят и отдельные фигуры.
    expect(TEXTURE_EXPECTED.matrixIds).toEqual(
      expect.arrayContaining([
        ID.matrixFloor,
        ID.matrixWater,
        ID.matrixWall,
        ID.groupRect,
        ID.groupArc,
        ID.groupLabel,
      ]),
    );
    for (const id of TEXTURE_EXPECTED.matrixIds) {
      expect(byId(id).matrix, id).toBeDefined();
    }
  });
});

describe('фикстура «Texture showcase»: токены, инициатива, ожидания', () => {
  it('видимые/скрытые токены, ручные HP и инициатива сходятся с ожиданиями', () => {
    expect(
      parsed.tokens
        .filter((token) => token.visible)
        .map((token) => token.label),
    ).toEqual([...TEXTURE_EXPECTED.visibleTokenLabels]);
    expect(
      parsed.tokens
        .filter((token) => !token.visible)
        .map((token) => token.label),
    ).toEqual([TEXTURE_EXPECTED.hiddenTokenLabel]);
    expect(
      parsed.tokens.filter((token) => token.visible).map((token) => token.id),
    ).toEqual([...TEXTURE_EXPECTED.visibleTokenIds]);
    expect(TEXTURE_EXPECTED.hiddenTokenId).toBe(TK.hidden);
    expect(TEXTURE_EXPECTED.turnTokenId).toBe(TK.pc);
    expect(TEXTURE_EXPECTED.turnTokenLabel).toBe('Mira Voss');
    // PC без листа: ручные виталии вместо memberId/characterId.
    for (const token of parsed.tokens) {
      expect(token.memberId).toBeUndefined();
      expect(token.characterId).toBeUndefined();
      expect(token.showHp).toBe(true);
      expect(token.manualVitals).toBeDefined();
    }
    expect(parsed.tokens.find((token) => token.id === TK.pc)).toMatchObject({
      kind: 'pc',
      manualVitals: { current: 21, max: 28 },
    });
    expect(parsed.tokens.find((token) => token.id === TK.npc)).toMatchObject({
      kind: 'npc',
      manualVitals: { current: 12, max: 18 },
    });
    expect(parsed.tokens.find((token) => token.id === TK.hidden)).toMatchObject(
      { kind: 'enemy', visible: false, manualVitals: { current: 9, max: 12 } },
    );

    // Инициатива: раунд 2, ход PC; скрытый враг есть в записи, но ТВ его
    // строку и ход отбрасывает.
    expect(parsed.initiative).toEqual(TEXTURE_INITIATIVE);
    expect(parsed.initiative).toMatchObject({
      enabled: true,
      round: TEXTURE_EXPECTED.round,
      turnTokenId: TK.pc,
    });
    expect(parsed.initiative?.entries.map((entry) => entry.tokenId)).toEqual([
      TK.pc,
      TK.npc,
      TK.hidden,
    ]);
    expect(
      parsed.initiative?.entries.find((entry) => entry.tokenId === TK.hidden)
        ?.value,
    ).toBe(TEXTURE_EXPECTED.hiddenInitiativeValue);
    expect(TEXTURE_EXPECTED.visibleInitiativeTokenIds).toEqual([TK.pc, TK.npc]);
    expect(TEXTURE_EXPECTED.hpRingTokenIds).toEqual([TK.pc, TK.npc]);
    expect(TEXTURE_EXPECTED.editorHpRingTokenIds).toEqual([
      TK.pc,
      TK.npc,
      TK.hidden,
    ]);
    expect(TEXTURE_EXPECTED.stageCardLabels).toEqual(['Gallery Warden']);
  });

  it('подписи зон и ожидания реально есть в данных сцены', () => {
    const texts = collectSceneTexts(parsed);
    for (const text of TEXTURE_EXPECTED.zoneTexts) {
      expect(texts, `подпись «${text}»`).toContain(text);
    }
    const neighborTexts = collectSceneTexts(neighbor);
    for (const text of TEXTURE_EXPECTED.neighborTexts) {
      expect(neighborTexts, `подпись соседа «${text}»`).toContain(text);
    }
    expect(parsed.portals).toMatchObject([
      {
        id: TEXTURE_EXPECTED.portalId,
        label: TEXTURE_EXPECTED.portalLabel,
        targetSceneId: TEXTURE_NEIGHBOR_ID,
        ...TEXTURE_EXPECTED.portalPoint,
      },
    ]);
    // Портал — не поверхность: координаты на сетке 0.5 внутри 16×12.
    expect(Number.isInteger(TEXTURE_PORTAL_POINT.x * 2)).toBe(true);
    expect(Number.isInteger(TEXTURE_PORTAL_POINT.y * 2)).toBe(true);
  });
});
