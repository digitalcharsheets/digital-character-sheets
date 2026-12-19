import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  expandSelectionToTokenGroups,
  groupPrimitives,
  groupTokens,
  makeRect,
  parseSceneValue,
  pruneSingletonTokenGroups,
  removeTokens,
  resolveTokenGroupSelection,
  tokenGroupMembers,
  ungroupTokens,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { testToken } from '@tests/support/curve-validation-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Группы токенов (v10): `groupId` — плоское поле токена, без списка групп.
 * Проверяются group/ungroup, выбор/расширение, чистка одиночек и удаление;
 * группы примитивов не затрагиваются, смешанный выбор — отказ (`null`).
 */

const GROUP_RE = /^grp_[0-9A-HJKMNP-TV-Z]{10}$/;

const T1 = testToken({ id: 'tk_0000000001', x: 1, y: 1, label: 'А' });
const T2 = testToken({ id: 'tk_0000000002', x: 3, y: 1, label: 'Б' });
const T3 = testToken({ id: 'tk_0000000003', x: 5, y: 1, label: 'В' });
const T4 = testToken({ id: 'tk_0000000004', x: 7, y: 1, label: 'Г' });
const RECT_A = makeRect(GRID, { x: 1, y: 6 }, { x: 3, y: 8 }, 'floor')!;
const RECT_B = makeRect(GRID, { x: 5, y: 6 }, { x: 7, y: 8 }, 'floor')!;

function baseScene(): SceneRecord {
  let next = scene();
  for (const token of [T1, T2, T3, T4]) next = addToken(next, token);
  return addPrimitive(addPrimitive(next, RECT_A), RECT_B);
}

const tokenGroup = (record: SceneRecord, id: string): string | undefined =>
  record.tokens.find((token) => token.id === id)?.groupId;

function accepts(record: SceneRecord): boolean {
  try {
    parseSceneValue(record, null, true);
    return true;
  } catch {
    return false;
  }
}

describe('tokenGroupMembers и pruneSingletonTokenGroups', () => {
  it('состав группы — в порядке сцены; пустая/неизвестная группа — []', () => {
    const grouped = groupTokens(baseScene(), [T2.id, T1.id])!;
    const groupId = tokenGroup(grouped, T1.id)!;
    expect(tokenGroupMembers(grouped, groupId).map((t) => t.id)).toEqual([
      T1.id,
      T2.id,
    ]);
    expect(tokenGroupMembers(grouped, 'grp_0000000009')).toEqual([]);
    // Порядок переданных id не меняет порядок сцены.
    expect(tokenGroupMembers(grouped, groupId)[0].id).toBe(T1.id);
  });

  it('снимает groupId у одиночек, не трогает настоящие группы и примитивы', () => {
    const grouped = groupPrimitives(groupTokens(baseScene(), [T1.id, T2.id])!, [
      RECT_A.id,
      RECT_B.id,
    ])!;
    const singleton = {
      ...grouped,
      tokens: grouped.tokens.map((token) =>
        token.id === T3.id ? { ...token, groupId: 'grp_0123456789' } : token,
      ),
    };
    const pruned = pruneSingletonTokenGroups(singleton);
    expect(tokenGroup(pruned, T3.id)).toBeUndefined();
    expect(tokenGroup(pruned, T1.id)).toBe(tokenGroup(grouped, T1.id));
    expect(tokenGroup(pruned, T2.id)).toBe(tokenGroup(grouped, T2.id));
    // Группа примитивов не затронута.
    expect(pruned.primitives[0].groupId).toBe(grouped.primitives[0].groupId);
    expect(pruneSingletonTokenGroups(grouped)).toBe(grouped);
  });
});

describe('groupTokens', () => {
  it('группирует ≥ 2 токенов новым grp_; результат проходит strict v10', () => {
    const source = baseScene();
    const grouped = groupTokens(source, [T1.id, T3.id])!;
    const groupId = tokenGroup(grouped, T1.id)!;
    expect(groupId).toMatch(GROUP_RE);
    expect(tokenGroup(grouped, T3.id)).toBe(groupId);
    expect(tokenGroup(grouped, T2.id)).toBeUndefined();
    expect(tokenGroup(grouped, T4.id)).toBeUndefined();
    // Исходная сцена не мутирована.
    expect(tokenGroup(source, T1.id)).toBeUndefined();
    expect(accepts(grouped)).toBe(true);
    // Примитивы не получили группу и не смешались с токенами.
    expect(grouped.primitives.every((p) => p.groupId === undefined)).toBe(true);
  });

  it('меньше двух токенов или смешанный выбор — null', () => {
    const source = baseScene();
    expect(groupTokens(source, [])).toBeNull();
    expect(groupTokens(source, [T1.id])).toBeNull();
    expect(groupTokens(source, ['tk_ZZZZZZZZZZ'])).toBeNull();
    // Смешанный выбор (есть примитив) отклоняется целиком.
    expect(groupTokens(source, [T1.id, T2.id, RECT_A.id])).toBeNull();
    expect(groupTokens(source, [T1.id, RECT_A.id])).toBeNull();
    expect(groupTokens(source, [RECT_A.id, RECT_B.id])).toBeNull();
  });

  it('повторная группировка полного состава — no-op; старые группы чистятся', () => {
    let next = groupTokens(baseScene(), [T1.id, T2.id])!;
    const first = tokenGroup(next, T1.id)!;
    expect(groupTokens(next, [T2.id, T1.id])).toBe(next);

    next = groupTokens(next, [T3.id, T4.id])!;
    const second = tokenGroup(next, T3.id)!;
    expect(second).not.toBe(first);

    // T2 и T3 уходят в новую группу; от старых осталось по одному — сняты.
    const regrouped = groupTokens(next, [T2.id, T3.id])!;
    const third = tokenGroup(regrouped, T2.id)!;
    expect(third).toMatch(GROUP_RE);
    expect(third).not.toBe(first);
    expect(third).not.toBe(second);
    expect(tokenGroup(regrouped, T3.id)).toBe(third);
    expect(tokenGroup(regrouped, T1.id)).toBeUndefined();
    expect(tokenGroup(regrouped, T4.id)).toBeUndefined();
    expect(accepts(regrouped)).toBe(true);
  });

  it('группа примитивов не мешает и не смешивается с токен-группой', () => {
    const primitives = groupPrimitives(baseScene(), [RECT_A.id, RECT_B.id])!;
    const grouped = groupTokens(primitives, [T1.id, T2.id])!;
    expect(tokenGroup(grouped, T1.id)).not.toBe(
      primitives.primitives[0].groupId,
    );
    expect(grouped.primitives[0].groupId).toBe(
      primitives.primitives[0].groupId,
    );
    expect(accepts(grouped)).toBe(true);
  });
});

describe('ungroupTokens', () => {
  it('снимает groupId у всех участников затронутых групп, чужие не трогает', () => {
    let next = groupTokens(baseScene(), [T1.id, T2.id, T3.id])!;
    // Вторая группа: T4 и новый токен.
    const extra = testToken({ id: 'tk_0000000005', x: 9, y: 1 });
    next = addToken(next, extra);
    next = groupTokens(next, [T4.id, extra.id])!;
    const second = tokenGroup(next, T4.id)!;

    const ungrouped = ungroupTokens(next, [T1.id])!;
    for (const id of [T1.id, T2.id, T3.id]) {
      expect(tokenGroup(ungrouped, id)).toBeUndefined();
    }
    expect(tokenGroup(ungrouped, T4.id)).toBe(second);
    expect(tokenGroup(ungrouped, extra.id)).toBe(second);
    expect(accepts(ungrouped)).toBe(true);

    // Без групп — та же сцена; смешанный выбор — отказ null.
    expect(ungroupTokens(next, ['tk_ZZZZZZZZZZ'])).toBe(next);
    expect(ungroupTokens(next, [T1.id, RECT_A.id])).toBeNull();
    expect(ungroupTokens(next, [RECT_A.id])).toBeNull();
  });

  it('не трогает группы примитивов', () => {
    let next = groupPrimitives(baseScene(), [RECT_A.id, RECT_B.id])!;
    const primitiveGroup = next.primitives[0].groupId;
    next = groupTokens(next, [T1.id, T2.id])!;
    const ungrouped = ungroupTokens(next, [T1.id])!;
    expect(ungrouped.primitives[0].groupId).toBe(primitiveGroup);
    expect(ungrouped.primitives[1].groupId).toBe(primitiveGroup);
  });
});

describe('resolveTokenGroupSelection и expandSelectionToTokenGroups', () => {
  it('клик по одиночному токену берёт группу; single — только id', () => {
    const grouped = groupTokens(baseScene(), [T1.id, T3.id])!;
    expect(resolveTokenGroupSelection(grouped, T1.id)).toEqual([T1.id, T3.id]);
    expect(resolveTokenGroupSelection(grouped, T3.id)).toEqual([T1.id, T3.id]);
    expect(
      resolveTokenGroupSelection(grouped, T1.id, { single: true }),
    ).toEqual([T1.id]);
    expect(resolveTokenGroupSelection(grouped, T2.id)).toEqual([T2.id]);
    expect(resolveTokenGroupSelection(grouped, 'tk_ZZZZZZZZZZ')).toEqual([
      'tk_ZZZZZZZZZZ',
    ]);
  });

  it('расширяет выделение токенов до групп, сохраняя примитивы и порядок', () => {
    const grouped = groupTokens(baseScene(), [T1.id, T3.id])!;
    const single: SceneSelection = { kind: 'token', id: T1.id };
    expect(expandSelectionToTokenGroups(grouped, single)).toEqual({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T3.id],
    });
    expect(
      expandSelectionToTokenGroups(grouped, {
        kind: 'mixed',
        primitiveIds: [RECT_A.id],
        tokenIds: [T3.id],
      }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T3.id, T1.id],
    });
    // Без группы, с примитивами и пустое — без изменений (та же ссылка).
    const primitiveOnly: SceneSelection = {
      kind: 'primitive',
      ids: [RECT_A.id],
    };
    expect(expandSelectionToTokenGroups(grouped, primitiveOnly)).toBe(
      primitiveOnly,
    );
    const ungrouped: SceneSelection = { kind: 'token', id: T2.id };
    expect(expandSelectionToTokenGroups(grouped, ungrouped)).toBe(ungrouped);
    expect(expandSelectionToTokenGroups(grouped, null)).toBeNull();
  });
});

describe('removeTokens: чистка групп и инициативы', () => {
  it('удаление из тройки оставляет группу, из пары — снимает groupId', () => {
    const next = groupTokens(baseScene(), [T1.id, T2.id, T3.id])!;
    const groupId = tokenGroup(next, T1.id)!;
    const afterOne = removeTokens(next, [T1.id]);
    expect(tokenGroup(afterOne, T2.id)).toBe(groupId);
    expect(tokenGroup(afterOne, T3.id)).toBe(groupId);
    const afterTwo = removeTokens(afterOne, [T2.id]);
    expect(tokenGroup(afterTwo, T3.id)).toBeUndefined();
    expect(accepts(afterTwo)).toBe(true);
  });

  it('инициатива очищается, трекер сохраняется; группа не мешает', () => {
    const initiative = {
      enabled: true,
      round: 2,
      turnTokenId: T1.id,
      entries: [
        { tokenId: T1.id, value: 15 },
        { tokenId: T2.id, value: 9 },
      ],
    };
    const grouped = groupTokens({ ...baseScene(), initiative }, [
      T1.id,
      T2.id,
    ])!;
    const after = removeTokens(grouped, [T1.id]);
    expect(after.initiative).toEqual({
      enabled: true,
      round: 2,
      turnTokenId: null,
      entries: [{ tokenId: T2.id, value: 9 }],
    });
    // T2 остался один в группе — groupId снят.
    expect(tokenGroup(after, T2.id)).toBeUndefined();
    expect(accepts(after)).toBe(true);
  });
});
