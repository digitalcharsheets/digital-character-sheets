import { describe, expect, it } from 'vitest';

import {
  addToken,
  groupPrimitives,
  groupTokens,
  instantiateSceneTemplate,
  instantiateTemplateContent,
  parseSceneValue,
  parseTemplateContent,
  planSceneDuplicate,
  SCENE_TEMPLATES,
  userTemplateFromScene,
  type SceneRecord,
} from '@/lib/scene';

import {
  LOCATION_ID,
  testPortal,
  testToken,
} from '@tests/support/curve-validation-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  acceptsScene,
  RECT_A,
  RECT_B,
  T1,
  T2,
  T3,
  T4,
  TOKEN_GROUP_RE,
  tokenByLabel,
  tokenGroupBaseScene,
} from '@tests/support/scene-token-group-fixtures';

/**
 * Токен-группы в дубликате сцены и шаблонах (v10): `planSceneDuplicate`
 * ремапит группы обоих видов, переносит инициативу и не тащит порталы;
 * шаблоны (встроенные и пользовательские) токен-групп не хранят, а группы
 * примитивов сохраняют с новыми id при материализации.
 */

function parsePlan(plan: ReturnType<typeof planSceneDuplicate>): SceneRecord {
  return parseSceneValue(
    {
      v: 10,
      id: 'sc_0000000000',
      name: plan.name,
      grid: plan.grid,
      background: plan.background,
      texture: plan.texture,
      primitives: plan.primitives,
      tokens: plan.tokens,
      visibleToPlayers: false,
      ...(plan.initiative === undefined ? {} : { initiative: plan.initiative }),
      rev: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    null,
    true,
  );
}

function duplicateSource(): SceneRecord {
  let next = groupPrimitives(tokenGroupBaseScene(), [RECT_A.id, RECT_B.id])!;
  next = groupTokens(next, [T1.id, T2.id])!;
  next = groupTokens(next, [T3.id, T4.id])!;
  const singleton = testToken({
    id: 'tk_0000000005',
    x: 9,
    y: 1,
    label: 'Одиночка',
  });
  next = addToken(next, { ...singleton, groupId: 'grp_0000000099' });
  return {
    ...next,
    locationId: LOCATION_ID,
    portals: [testPortal()],
    initiative: {
      enabled: true,
      round: 2,
      turnTokenId: T1.id,
      entries: [
        { tokenId: T1.id, value: 18 },
        { tokenId: T3.id, value: 12 },
      ],
    },
  };
}

describe('planSceneDuplicate: токен-группы, инициатива и отсутствие порталов', () => {
  it('ремапит группы примитивов и токенов, инициативу и не тащит порталы', () => {
    const source = duplicateSource();
    const plan = planSceneDuplicate(source);
    expect(plan).not.toHaveProperty('portals');
    expect(plan.name).toBe(`${source.name} (copy)`);
    expect(plan.primitives).toHaveLength(2);
    const primitiveGroup = plan.primitives[0].groupId!;
    expect(primitiveGroup).toMatch(TOKEN_GROUP_RE);
    expect(plan.primitives[1].groupId).toBe(primitiveGroup);
    expect(primitiveGroup).not.toBe(source.primitives[0].groupId);

    const g1 = tokenByLabel(plan, 'А').groupId!;
    const g2 = tokenByLabel(plan, 'В').groupId!;
    expect(g1).toMatch(TOKEN_GROUP_RE);
    expect(tokenByLabel(plan, 'Б').groupId).toBe(g1);
    expect(g2).toMatch(TOKEN_GROUP_RE);
    expect(tokenByLabel(plan, 'Г').groupId).toBe(g2);
    expect(g1).not.toBe(g2);
    expect(g1).not.toBe(primitiveGroup);
    expect(g2).not.toBe(primitiveGroup);
    // Одиночная исходная группа в копии не создаётся.
    expect(tokenByLabel(plan, 'Одиночка')).not.toHaveProperty('groupId');

    // Инициатива перенесена на новые id; turnTokenId указывает на копию T1.
    expect(plan.initiative?.entries).toHaveLength(2);
    expect(plan.initiative?.turnTokenId).toBe(tokenByLabel(plan, 'А').id);
    expect(plan.initiative?.entries[0].tokenId).toBe(
      tokenByLabel(plan, 'А').id,
    );
    expect(plan.initiative?.entries[1].tokenId).toBe(
      tokenByLabel(plan, 'В').id,
    );
    // Пробная запись с новыми id проходит strict v10.
    expect(parsePlan(plan)).toMatchObject({ v: 10 });
  });
});

describe('шаблоны: токены без групп, группы примитивов сохраняются', () => {
  it('встроенные пресеты не содержат token.groupId; инстанцирование валидно', () => {
    for (const template of SCENE_TEMPLATES) {
      for (const token of template.tokens) {
        expect(token.groupId, template.id).toBeUndefined();
      }
      const payload = instantiateSceneTemplate(template.id);
      expect(payload.tokens.every((token) => token.groupId === undefined)).toBe(
        true,
      );
    }
  });

  it('userTemplateFromScene снимает группу токенов, но хранит группы примитивов', () => {
    let source = groupPrimitives(tokenGroupBaseScene(), [
      RECT_A.id,
      RECT_B.id,
    ])!;
    source = groupTokens(source, [T1.id, T2.id])!;
    const template = userTemplateFromScene(source, {
      name: 'С группой',
      id: 'tpl_0000000001',
    });
    expect(template.content.primitives[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(template.content.primitives[1].groupId).toBe(
      template.content.primitives[0].groupId,
    );
    expect(
      template.content.tokens.every((token) => token.groupId === undefined),
    ).toBe(true);
    expect(JSON.stringify(template.content.tokens)).not.toContain('groupId');
  });

  it('parseTemplateContent снимает token.groupId; смешанный groupId — отказ', () => {
    const source = tokenGroupBaseScene();
    const withGroups = {
      grid: source.grid,
      background: source.background,
      texture: source.texture,
      primitives: [RECT_A, RECT_B].map((primitive) => ({
        ...primitive,
        groupId: 'grp_0000000001',
      })),
      tokens: [
        { ...T1, groupId: 'grp_0000000002' },
        { ...T2, groupId: 'grp_0000000002' },
      ],
    };
    const parsed = parseTemplateContent(withGroups)!;
    expect(parsed.primitives[0].groupId).toBe('grp_0000000001');
    expect(parsed.tokens.every((token) => token.groupId === undefined)).toBe(
      true,
    );
    // Тот же grp_ у примитивов и токенов — смешение: строгий разбор отвергает.
    expect(
      parseTemplateContent({
        ...withGroups,
        tokens: [
          { ...T1, groupId: 'grp_0000000001' },
          { ...T2, groupId: 'grp_0000000001' },
        ],
      }),
    ).toBeNull();
  });

  it('instantiateTemplateContent ремапит группы примитивов и не переносит группы токенов', () => {
    const content = {
      grid: GRID,
      background: 'stone-dark' as const,
      texture: 'off' as const,
      primitives: [
        { ...RECT_A, groupId: 'grp_0000000001' },
        { ...RECT_B, groupId: 'grp_0000000001' },
      ],
      tokens: [{ ...T1, groupId: 'grp_0000000002' }],
    };
    const materialized = instantiateTemplateContent(content, {
      name: 'Шаблон',
    });
    expect(materialized.primitives[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(materialized.primitives[1].groupId).toBe(
      materialized.primitives[0].groupId,
    );
    expect(materialized.primitives[0].groupId).not.toBe('grp_0000000001');
    expect(materialized.tokens[0]).not.toHaveProperty('groupId');
    expect(materialized.tokens[0].id).not.toBe(T1.id);
  });

  it('acceptsScene: пресет materialize без групп токенов проходит strict v10', () => {
    const payload = instantiateSceneTemplate('camp');
    const probe: SceneRecord = {
      v: 10,
      id: 'sc_0000000000',
      name: payload.name,
      grid: payload.grid,
      background: payload.background,
      texture: payload.texture,
      primitives: payload.primitives,
      tokens: payload.tokens,
      visibleToPlayers: false,
      rev: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(acceptsScene(probe)).toBe(true);
    expect(probe.tokens.every((token) => token.groupId === undefined)).toBe(
      true,
    );
  });
});
