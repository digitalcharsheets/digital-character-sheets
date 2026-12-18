import { describe, expect, it } from 'vitest';

import {
  duplicateSceneName,
  parseSceneValue,
  planSceneDuplicate,
  SCENE_DUPLICATE_SUFFIX,
  SCENE_LIMITS,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import {
  isSceneGroupId,
  isScenePrimitiveId,
  isSceneTokenId,
} from '@/lib/storage/shared';

import {
  CLIP_IDS,
  clipboardScene,
  fillerLabels,
  fillerTokens,
  polygonOfPoints,
  SMALL_GRID,
} from '@tests/support/scene-clipboard-fixtures';
import {
  ARC_SOURCE,
  asRecord,
  expectDuplicateError,
  expectValid,
  sourceScene,
} from '@tests/support/scene-duplicate-fixtures';

/**
 * План дубликата сцены (G5.3): имя `{name} (copy)`, новые id примитивов,
 * токенов и инициативы, плоские группы с новыми `grp_`, ссылки на
 * листы/участников сохраняются, порталы/локация не переносятся, лимиты и
 * invalid-source проверяются до сборки. Инициатива, legacy-конфликт PC и
 * повторное дублирование — в `scene-duplicate-extra.test.ts`.
 */

describe('duplicateSceneName', () => {
  it('добавляет суффикс (copy) и укладывается в 80 символов', () => {
    expect(SCENE_DUPLICATE_SUFFIX).toBe(' (copy)');
    expect(duplicateSceneName('Зал')).toBe('Зал (copy)');
    expect(duplicateSceneName('  Зал  ')).toBe('Зал (copy)');
    expect(duplicateSceneName('   ')).toBe('scene (copy)');

    const long = 'я'.repeat(SCENE_LIMITS.nameChars);
    const copied = duplicateSceneName(long);
    expect(copied.length).toBe(SCENE_LIMITS.nameChars);
    expect(copied.endsWith(' (copy)')).toBe(true);
    expect(copied.startsWith('я'.repeat(73))).toBe(true);

    // От 80-символьного имени второй суффикс уже не помещается: база режется,
    // и в конце остаётся ровно один «(copy)».
    const nested = duplicateSceneName(copied);
    expect(nested.length).toBe(SCENE_LIMITS.nameChars);
    expect(nested.endsWith(' (copy)')).toBe(true);
    expect(nested.endsWith(' (copy) (copy)')).toBe(false);
    // Если база помещается, оба суффикса сохраняются.
    const medium = 'A'.repeat(60);
    const twice = duplicateSceneName(duplicateSceneName(medium));
    expect(twice).toBe(`${medium} (copy) (copy)`);
    expect(twice.length).toBeLessThanOrEqual(SCENE_LIMITS.nameChars);
    expect(duplicateSceneName('A (copy)')).toBe('A (copy) (copy)');
    // 73 символа базы + 7 суффикса = ровно 80, хвостовые пробелы не копятся.
    expect(duplicateSceneName(`${'x'.repeat(72)} `)).toBe(
      `${'x'.repeat(72)} (copy)`,
    );
  });
});

describe('planSceneDuplicate', () => {
  it('переносит содержимое с новыми id, группами и инициативой, без порталов', () => {
    const source = sourceScene();
    expectValid(source);
    const snapshot = structuredClone(source);
    const plan = planSceneDuplicate(source);

    expect(plan.name).toBe('Зал (copy)');
    expect(plan.grid).toEqual(source.grid);
    expect(plan.background).toBe(source.background);
    expect(plan.texture).toBe(source.texture);
    expect(plan.visibleToPlayers).toBe(false);
    expect(plan.primitives).toHaveLength(source.primitives.length);
    expect(plan.tokens).toHaveLength(source.tokens.length);
    expect('portals' in plan).toBe(false);
    expect('locationId' in plan).toBe(false);
    expect('chapterId' in plan).toBe(false);
    expect('initiative' in plan).toBe(true);

    // Источник не мутирован.
    expect(source).toEqual(snapshot);
    expect(plan.primitives).not.toBe(source.primitives);
    expect(plan.tokens).not.toBe(source.tokens);

    // Новые id, z-порядок и геометрия сохранены; дуга осталась дугой.
    const sourceIds = new Set(source.primitives.map((p) => p.id));
    const planIds = new Set(plan.primitives.map((p) => p.id));
    expect(planIds.size).toBe(source.primitives.length);
    for (const primitive of plan.primitives) {
      expect(sourceIds.has(primitive.id)).toBe(false);
      expect(isScenePrimitiveId(primitive.id)).toBe(true);
    }
    expect(plan.primitives.map((p) => p.kind)).toEqual(
      source.primitives.map((p) => p.kind),
    );
    const arc = plan.primitives[plan.primitives.length - 1];
    expect(arc).toMatchObject({ ...ARC_SOURCE, id: arc.id });
    expect(arc.id).not.toBe(ARC_SOURCE.id);

    // Плоская группа из трёх стен — новый grp_, состав и z-порядок те же.
    const walls = plan.primitives.filter((p) => p.groupId !== undefined);
    expect(walls).toHaveLength(3);
    const newGroup = walls[0].groupId;
    expect(isSceneGroupId(newGroup)).toBe(true);
    expect(newGroup).not.toBe(CLIP_IDS.wallsGroup);
    expect(walls.every((p) => p.groupId === newGroup)).toBe(true);
    expect(plan.primitives[0].groupId).toBeUndefined();
    expect(plan.primitives[4].groupId).toBeUndefined();

    // Ссылки на листы/участников сохранены (та же таблица), ручные виталии и
    // видимость не тронуты.
    expect(plan.tokens[0]).toMatchObject({
      kind: 'pc',
      memberId: CLIP_IDS.pcMember,
      characterId: CLIP_IDS.pcCharacter,
      label: 'Герой',
      visible: true,
      showHp: true,
      manualVitals: { current: 5, max: 10 },
    });
    expect(plan.tokens[1]).toMatchObject({
      kind: 'npc',
      characterId: CLIP_IDS.npcCharacter,
      visible: true,
      showHp: false,
    });
    const newTokenIds = plan.tokens.map((token) => token.id);
    expect(new Set(newTokenIds).size).toBe(3);
    for (const token of plan.tokens) {
      expect(isSceneTokenId(token.id)).toBe(true);
      expect(source.tokens.some((item) => item.id === token.id)).toBe(false);
    }

    // Инициатива ремаплена: строки и turnTokenId указывают на новые токены.
    expect(plan.initiative).toMatchObject({
      enabled: true,
      round: 3,
      turnTokenId: newTokenIds[0],
    });
    expect(plan.initiative?.entries).toEqual([
      { tokenId: newTokenIds[0], value: 18 },
      { tokenId: newTokenIds[2], value: 7 },
    ]);

    // План собирается в валидную новую сцену (create + PATCH): memberId
    // сохранён, значит проверка состава стола обязательна и проходит.
    const record = asRecord(plan);
    expectValid(record);
    expect(() => parseSceneValue(record, new Set(), true)).toThrow(
      /not a member of the party/,
    );
    expect(record.portals).toBeUndefined();
    expect(record.locationId).toBeUndefined();
    expect(record.initiative?.turnTokenId).toBe(newTokenIds[0]);
    expect(record.visibleToPlayers).toBe(false);
  });
});

describe('лимиты и невалидный источник', () => {
  it('отклоняет источник сверх 300 примитивов, 64 токенов и 600 точек', () => {
    const base = {
      grid: SMALL_GRID,
      primitives: [] as ScenePrimitive[],
      tokens: [] as SceneToken[],
    };
    const manyPrimitives = clipboardScene({
      ...base,
      primitives: fillerLabels(SCENE_LIMITS.primitivesPerScene + 1, SMALL_GRID),
    });
    expectDuplicateError(
      () => planSceneDuplicate(manyPrimitives),
      'limit-primitives',
    );

    const manyTokens = clipboardScene({
      ...base,
      tokens: fillerTokens(SCENE_LIMITS.tokensPerScene + 1, SMALL_GRID),
    });
    expectDuplicateError(() => planSceneDuplicate(manyTokens), 'limit-tokens');

    const polygons: ScenePrimitive[] = [];
    for (let index = 0; index < 10; index += 1) {
      polygons.push(
        polygonOfPoints(
          `sp_${String(index + 1).padStart(10, '0')}`,
          64,
          SMALL_GRID,
        ),
      );
    }
    const manyPoints = clipboardScene({ ...base, primitives: polygons });
    expectDuplicateError(() => planSceneDuplicate(manyPoints), 'limit-points');
  });

  it('legacy off-grid геометрия не попадает в копию: invalid-source', () => {
    const legacy = clipboardScene({
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0.3,
          y: 1,
          w: 2,
          h: 2,
        },
      ],
      tokens: [],
    });
    expectDuplicateError(() => planSceneDuplicate(legacy), 'invalid-source');
  });

  it('проверяет имя и не мутирует источник при ошибке', () => {
    const source = clipboardScene({
      primitives: fillerLabels(SCENE_LIMITS.primitivesPerScene + 1, SMALL_GRID),
      tokens: [],
    });
    const snapshot = structuredClone(source);
    expectDuplicateError(() => planSceneDuplicate(source), 'limit-primitives');
    expect(source).toEqual(snapshot);
  });
});
