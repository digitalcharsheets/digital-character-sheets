import { describe, expect, it } from 'vitest';

import {
  asPayload,
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  PartySceneError,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  type SceneToken,
} from '@/lib/scene';

import {
  GROUP_ID,
  testArc,
  testLabel,
  testToken,
  withPrimitives,
  withTokens,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Схема v11 (группы токенов из v10): `groupId` у токенов — плоские
 * однородные группы. Строгий разбор принимает валидный `grp_…` у токенов,
 * проверяет формат и запрещает смешение с примитивами (один `groupId` не
 * может быть у обоих видов). Лимиты 64 токена/300 примитивов и чистка
 * одиночек остаются операционными (`ops/token-group.ts`), поэтому строгий
 * разбор, как и у примитивов, не требует ≥ 2 участников.
 */

const TOKEN_A = testToken({ id: 'tk_0000000001', x: 1, y: 1 });
const TOKEN_B = testToken({ id: 'tk_0000000002', x: 3, y: 1 });
const TOKEN_C = testToken({ id: 'tk_0000000003', x: 5, y: 1 });
const GRID = makeTestScene().grid;

function payloadError(parse: () => unknown): PartySceneError {
  try {
    parse();
  } catch (error) {
    if (error instanceof PartySceneError) return error;
    throw error;
  }
  throw new Error('ожидалась ошибка PartySceneError');
}

describe('strict v11: groupId у токенов', () => {
  it('схема v11 и токен-группа принимается, сохраняется и перечитывается', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(12);
    const tokens = [
      { ...TOKEN_A, groupId: GROUP_ID },
      { ...TOKEN_B, groupId: GROUP_ID },
      TOKEN_C,
    ];
    const parsed = parseSceneValue(withTokens(...tokens), null, true);
    expect(parsed.v).toBe(12);
    expect(parsed.tokens.map((token) => token.groupId)).toEqual([
      GROUP_ID,
      GROUP_ID,
      undefined,
    ]);
    const reread = parseSceneValue(
      JSON.parse(JSON.stringify(parsed)),
      null,
      true,
    );
    expect(reread).toEqual(parsed);
    expect(normalizeSceneRecord(parsed)).toEqual(parsed);
  });

  it('несколько токен-групп и групп примитивов с разными id — валидны', () => {
    const parsed = parseSceneValue(
      withPrimitives(
        testArc({ id: 'sp_0000000001', groupId: 'grp_0000000001' }),
        testLabel({ id: 'sp_0000000002', groupId: 'grp_0000000001' }),
      ),
      null,
      true,
    );
    expect(parsed.primitives).toHaveLength(2);
    const scene = parseSceneValue(
      {
        ...parsed,
        tokens: [
          { ...TOKEN_A, groupId: 'grp_0000000011' },
          { ...TOKEN_B, groupId: 'grp_0000000011' },
          { ...TOKEN_C, groupId: 'grp_0000000012' },
          { ...testToken({ id: 'tk_0000000004' }), groupId: 'grp_0000000012' },
        ],
      },
      null,
      true,
    );
    expect(scene.tokens.map((token) => token.groupId)).toEqual([
      'grp_0000000011',
      'grp_0000000011',
      'grp_0000000012',
      'grp_0000000012',
    ]);
    // Одиночная токен-группа синтаксически валидна: чистка — за ops.
    expect(
      parseSceneValue(
        withTokens({ ...TOKEN_A, groupId: 'grp_0000000013' }),
        null,
        true,
      ).tokens[0].groupId,
    ).toBe('grp_0000000013');
  });

  it.each([
    'grp_bad',
    'grp_012345678',
    'grp_01234567890',
    'grp_012345678i',
    '0123456789',
    'sp_0123456789',
    'grp_0123456789 ',
    42,
    null,
    ['grp_0123456789'],
  ])('отклоняет невалидный token.groupId: %s', (groupId) => {
    const token = testToken({ groupId });
    expect(() => parseSceneValue(withTokens(token), null, true)).toThrow(
      'token.groupId is invalid',
    );
    expect(() => parseScenePatch({ tokens: [token] }, GRID)).toThrow(
      'token.groupId is invalid',
    );
  });

  it('запрещает смешение: один groupId у примитива и токена — 400 invalid_payload', () => {
    const scene = withPrimitives(
      testArc({ groupId: GROUP_ID }),
      testLabel({ id: 'sp_0000000010', groupId: GROUP_ID }),
    );
    scene.tokens = [
      { ...TOKEN_A, groupId: GROUP_ID } as SceneToken,
      { ...TOKEN_B, groupId: GROUP_ID } as SceneToken,
    ];
    expect(() => parseSceneValue(scene, null, true)).toThrow(
      'groupId cannot be shared by primitives and tokens',
    );
    expect(normalizeSceneRecord(scene)).toBeNull();
    const error = payloadError(() =>
      asPayload(() => parseSceneValue(scene, null, true)),
    );
    expect(error.status).toBe(400);
    expect(error.reason).toBe('invalid_payload');
    expect(error.message).toContain(
      'groupId cannot be shared by primitives and tokens',
    );
  });

  it('PATCH: принимает группу токенов, отклоняет смешение в одном теле', () => {
    expect(
      parseScenePatch(
        {
          tokens: [
            { ...TOKEN_A, groupId: GROUP_ID },
            { ...TOKEN_B, groupId: GROUP_ID },
          ],
        },
        GRID,
      ).tokens?.map((token) => token.groupId),
    ).toEqual([GROUP_ID, GROUP_ID]);
    expect(() =>
      parseScenePatch(
        {
          primitives: [
            testArc({ id: 'sp_0000000001', groupId: GROUP_ID }),
            testLabel({ id: 'sp_0000000002', groupId: GROUP_ID }),
          ],
          tokens: [
            { ...TOKEN_A, groupId: GROUP_ID },
            { ...TOKEN_B, groupId: GROUP_ID },
          ],
        },
        GRID,
      ),
    ).toThrow('groupId cannot be shared by primitives and tokens');
    // Явный v: 10 и v: 11 больше не валидны, v: 12 — валиден.
    expect(() => parseScenePatch({ v: 10 }, GRID)).toThrow(
      'scene version is not supported',
    );
    expect(parseScenePatch({ v: 12, name: 'Зал' }, GRID)).toEqual({
      name: 'Зал',
    });
  });

  it('группа токенов не меняет лимит 64 и не требует поля matrix', () => {
    const tokens = Array.from(
      { length: SCENE_LIMITS.tokensPerScene },
      (_, index) => ({
        ...testToken({
          id: `tk_${String(index).padStart(10, '0')}`,
          x: (index % 20) + 0,
          y: Math.floor(index / 20),
        }),
        groupId: GROUP_ID,
      }),
    );
    expect(
      parseSceneValue(withTokens(...tokens), null, true).tokens,
    ).toHaveLength(SCENE_LIMITS.tokensPerScene);
    const tooMany = [
      ...tokens,
      { ...testToken({ id: 'tk_9999999999' }), groupId: GROUP_ID },
    ];
    expect(() => parseSceneValue(withTokens(...tooMany), null, true)).toThrow(
      `scene.tokens is longer than ${SCENE_LIMITS.tokensPerScene}`,
    );
  });
});
