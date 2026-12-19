import { describe, expect, it } from 'vitest';

import {
  asPayload,
  DEFAULT_TEXTURE,
  MIGRATED_TEXTURE,
  normalizeSceneRecord,
  normalizeTexture,
  parseScenePatch,
  parseSceneValue,
  PartySceneError,
  SCENE_SCHEMA_VERSION,
  type SceneMatrix,
  type SceneTexture,
} from '@/lib/scene';

import {
  LOCATION_ID,
  testLabel,
  testPortal,
  testToken,
  withPrimitives,
  withTokens,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Строгий разбор v10: `texture` обязателен и принимает только `off`/`soft`/
 * `strong`, `matrix`/мир валидируются по прежним правилам, PATCH принимает
 * `texture` и `v: 10`, а v9/v8 в записи и PATCH отвергаются как старые
 * версии. Группы токенов — в `scene-v10-token-groups.test.ts`, ленивое чтение
 * v9→v10 и старых версий — в `scene-v9-migration.test.ts`.
 */

const GRID = makeTestScene().grid;
const TEXTURES: readonly SceneTexture[] = ['off', 'soft', 'strong'];
const BAD_TEXTURES: unknown[] = [
  'medium',
  'none',
  'Off',
  'OFF',
  'soft ',
  '',
  null,
  1,
  true,
  [],
  {},
];
const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];
// Rect 6×3 в (4;4) со сдвигом на 25 клеток вправо: мировой образ вне холста.
const OUTSIDE_RECT = {
  id: 'sp_0000000001',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 4,
  y: 4,
  w: 6,
  h: 3,
  matrix: [1, 0, 0, 1, 25, 0] as SceneMatrix,
};

function withoutTexture(): Record<string, unknown> {
  const { texture: _texture, ...rest } = makeTestScene();
  return rest;
}

function payloadError(parse: () => unknown): PartySceneError {
  try {
    parse();
  } catch (error) {
    if (error instanceof PartySceneError) return error;
    throw error;
  }
  throw new Error('ожидалась ошибка PartySceneError');
}

describe('strict v10: версия, дефолты и normalizeTexture', () => {
  it('текущая схема v10, дефолты и миграционная фактура — off', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(10);
    expect(DEFAULT_TEXTURE).toBe('off');
    expect(MIGRATED_TEXTURE).toBe('off');
  });

  it('normalizeTexture принимает только off/soft/strong', () => {
    for (const texture of TEXTURES) {
      expect(normalizeTexture(texture)).toBe(texture);
    }
    for (const value of BAD_TEXTURES) {
      expect(() => normalizeTexture(value), String(value)).toThrow(
        'texture is not supported',
      );
    }
  });
});

describe('strict v10: texture в записи', () => {
  it('принимает все три значения, сохраняет и перечитывает без изменений', () => {
    for (const texture of TEXTURES) {
      const parsed = parseSceneValue(makeTestScene({ texture }), null, true);
      expect(parsed).toMatchObject({ v: 10, texture });
      const reread = parseSceneValue(
        JSON.parse(JSON.stringify(parsed)),
        null,
        true,
      );
      expect(reread).toEqual(parsed);
    }
  });

  it('без texture запись v10 невалидна: 400 invalid_payload', () => {
    expect(() => parseSceneValue(withoutTexture(), null, true)).toThrow(
      'texture is not supported',
    );
    const error = payloadError(() =>
      asPayload(() => parseSceneValue(withoutTexture(), null, true)),
    );
    expect(error.status).toBe(400);
    expect(error.reason).toBe('invalid_payload');
    expect(error.message).toContain('texture is not supported');
    expect(normalizeSceneRecord(withoutTexture())).toBeNull();
  });

  it('неизвестное значение texture отклоняется в записи, а не подменяется off', () => {
    for (const texture of BAD_TEXTURES) {
      const scene = { ...makeTestScene(), texture };
      expect(() => parseSceneValue(scene, null, true), String(texture)).toThrow(
        'texture is not supported',
      );
      expect(normalizeSceneRecord(scene), String(texture)).toBeNull();
    }
  });

  it('текстурная запись не теряет соседние поля и лишние поля отбрасывает', () => {
    const parsed = parseSceneValue(
      {
        ...makeTestScene({
          texture: 'strong',
          background: 'paper',
          visibleToPlayers: true,
        }),
        extra: 'drop-me',
      },
      null,
      true,
    );
    expect(parsed).toMatchObject({
      v: 10,
      texture: 'strong',
      background: 'paper',
      visibleToPlayers: true,
    });
    expect(parsed).not.toHaveProperty('extra');
  });
});

describe('strict v10: matrix и мировые границы', () => {
  it('валидная matrix у фигуры и метки сохраняется в записи v10', () => {
    const parsed = parseSceneValue(
      withPrimitives(
        {
          id: 'sp_0000000001',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 4,
          y: 4,
          w: 6,
          h: 3,
          matrix: ROTATE_90,
        },
        testLabel({ matrix: ROTATE_90 }),
      ),
      null,
      true,
    );
    expect(parsed.v).toBe(10);
    expect(parsed.texture).toBe('off');
    for (const primitive of parsed.primitives) {
      expect(primitive.matrix).toEqual(ROTATE_90);
    }
  });

  it('matrix, выводящая мир за холст, отклоняется и в записи, и в PATCH', () => {
    expect(() =>
      parseSceneValue(withPrimitives(OUTSIDE_RECT), null, true),
    ).toThrow('primitive is outside the scene canvas');
    expect(() => parseScenePatch({ primitives: [OUTSIDE_RECT] }, GRID)).toThrow(
      'primitive is outside the scene canvas',
    );
    expect(
      normalizeSceneRecord({
        ...makeTestScene({ texture: 'soft' }),
        primitives: [OUTSIDE_RECT],
      }),
    ).toBeNull();
  });

  it('lenientGeometry не ослабляет мир и не спасает запись с битым texture', () => {
    expect(() =>
      parseSceneValue(withPrimitives(OUTSIDE_RECT), null, true, {
        lenientGeometry: true,
      }),
    ).toThrow('primitive is outside the scene canvas');
    expect(
      normalizeSceneRecord({
        ...makeTestScene({ texture: 'medium' as SceneTexture }),
        primitives: [OUTSIDE_RECT],
      }),
    ).toBeNull();
  });

  it('matrix на токене, портале и самой сцене по-прежнему запрещена', () => {
    const token = testToken({ matrix: ROTATE_90 });
    expect(() => parseSceneValue(withTokens(token), null, true)).toThrow(
      'matrix is not allowed for tokens',
    );
    const withPortal = {
      ...makeTestScene(),
      locationId: LOCATION_ID,
      portals: [testPortal({ matrix: ROTATE_90 })],
    };
    expect(() => parseSceneValue(withPortal, null, true)).toThrow(
      'matrix is not allowed for portals',
    );
    expect(() =>
      parseSceneValue({ ...makeTestScene(), matrix: ROTATE_90 }, null, true),
    ).toThrow('matrix is not allowed on the scene');
  });
});

describe('strict v10: PATCH', () => {
  it('принимает texture с v: 10 и без v, остальные поля не трогает', () => {
    expect(parseScenePatch({ texture: 'soft' }, GRID)).toEqual({
      texture: 'soft',
    });
    expect(parseScenePatch({ v: 10, texture: 'strong' }, GRID)).toEqual({
      texture: 'strong',
    });
    expect(
      parseScenePatch({ background: 'paper', texture: 'off' }, GRID),
    ).toEqual({ background: 'paper', texture: 'off' });
    // PATCH без texture не добавляет ключ: поле записи не затирается.
    expect(parseScenePatch({ name: 'Зал' }, GRID)).toEqual({ name: 'Зал' });
  });

  it('отклоняет неизвестное значение texture: 400 invalid_payload', () => {
    for (const texture of BAD_TEXTURES) {
      expect(() => parseScenePatch({ texture }, GRID), String(texture)).toThrow(
        'texture is not supported',
      );
    }
    const error = payloadError(() =>
      asPayload(() => parseScenePatch({ texture: 'medium' }, GRID)),
    );
    expect(error.status).toBe(400);
    expect(error.reason).toBe('invalid_payload');
  });

  it('PATCH v7, v8, v9 и v11 отклоняются как неподдерживаемая версия', () => {
    for (const version of [7, 8, 9, 11]) {
      expect(() =>
        parseScenePatch({ v: version, texture: 'soft' }, GRID),
      ).toThrow('scene version is not supported');
    }
    const error = payloadError(() =>
      asPayload(() => parseScenePatch({ v: 8, texture: 'soft' }, GRID)),
    );
    expect(error.status).toBe(400);
    expect(error.reason).toBe('invalid_payload');
    expect(error.message).toContain('scene version is not supported');
  });

  it('явный v: 8, v: 9 и v: 11 отвергаются как версия', () => {
    for (const version of [8, 9, 11]) {
      expect(() =>
        parseSceneValue({ ...makeTestScene(), v: version }, null, true),
      ).toThrow('scene version is not supported');
    }
  });
});
