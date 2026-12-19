import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  groupTokens,
  makeRect,
  parseSceneValue,
  transformTarget,
  translateSelectionInGrid,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { testToken } from '@tests/support/curve-validation-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Групповой сдвиг токен-групп (v10): пересечение допустимых сдвигов всех
 * участников — один шаг 0.5 на всех, поэтому формация не «сплющивается» у
 * края; если сдвиг невозможен, сцена не меняется. HP/инициатива/visible/
 * showHp/привязка к листу и уникальность PC — per-token; ручек трансформации
 * у токен-групп нет.
 */

const T1 = testToken({ id: 'tk_0000000001', x: 1, y: 2, label: 'А' });
const T2 = testToken({ id: 'tk_0000000002', x: 3, y: 2, label: 'Б' });
const T3 = testToken({ id: 'tk_0000000003', x: 5, y: 2, label: 'В' });
const RECT = makeRect(GRID, { x: 20, y: 10 }, { x: 24, y: 12 }, 'floor')!;
const RECT_FAR = makeRect(GRID, { x: 1, y: 12 }, { x: 3, y: 14 }, 'floor')!;

function baseScene(): SceneRecord {
  let next = addPrimitive(scene(), RECT);
  next = addPrimitive(next, RECT_FAR);
  for (const token of [T1, T2, T3]) next = addToken(next, token);
  return next;
}

function accepts(record: SceneRecord): boolean {
  try {
    parseSceneValue(record, null, true);
    return true;
  } catch {
    return false;
  }
}

const tokenX = (record: SceneRecord, id: string): number =>
  record.tokens.find((token) => token.id === id)!.x;

const tokenY = (record: SceneRecord, id: string): number =>
  record.tokens.find((token) => token.id === id)!.y;

describe('translateSelectionInGrid: групповая формация токенов', () => {
  it('двигает группу целиком одним шагом 0.5, сохраняя взаимные смещения', () => {
    const source = groupTokens(baseScene(), [T1.id, T2.id, T3.id])!;
    const groupId = source.tokens[0].groupId!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id, T3.id],
    };
    const moved = translateSelectionInGrid(source, selection, 1, 0.5);
    expect([T1.id, T2.id, T3.id].map((id) => tokenX(moved, id))).toEqual([
      2, 4, 6,
    ]);
    expect([T1.id, T2.id, T3.id].map((id) => tokenY(moved, id))).toEqual([
      2.5, 2.5, 2.5,
    ]);
    // groupId и per-token поля не изменились; примитивы не двинулись.
    for (const token of moved.tokens) expect(token.groupId).toBe(groupId);
    expect(moved.primitives[0]).toMatchObject({ x: 20, y: 10 });
    expect(source.tokens[0]).toMatchObject({ x: 1, y: 2 });
    expect(accepts(moved)).toBe(true);
  });

  it('у правого/нижнего края сдвиг ограничен общим пересечением, а не поштучно', () => {
    const source = groupTokens(baseScene(), [T1.id, T2.id, T3.id])!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id, T3.id],
    };
    const right = translateSelectionInGrid(source, selection, 100, 0);
    // T3 (x=5, size=1) упирается в 24 → сдвиг 18 на всех.
    expect([T1.id, T2.id, T3.id].map((id) => tokenX(right, id))).toEqual([
      19, 21, 23,
    ]);
    // Относительные смещения (2 и 4) сохранены: формация не сплющена.
    expect(tokenX(right, T2.id) - tokenX(right, T1.id)).toBe(2);
    expect(tokenX(right, T3.id) - tokenX(right, T1.id)).toBe(4);
    expect(accepts(right)).toBe(true);

    const up = translateSelectionInGrid(source, selection, 0, -100);
    expect([T1.id, T2.id, T3.id].map((id) => tokenY(up, id))).toEqual([
      0, 0, 0,
    ]);
    expect(accepts(up)).toBe(true);
  });

  it('формация у двух противоположных краёв не «сплющивается»: сдвиг 0', () => {
    let next = scene();
    const left = testToken({ id: 'tk_0000000011', x: 0, y: 5, size: 2 });
    const right = testToken({ id: 'tk_0000000012', x: 22, y: 5, size: 2 });
    next = addToken(addToken(next, left), right);
    next = groupTokens(next, [left.id, right.id])!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [left.id, right.id],
    };
    // По X допустимый диапазон [0, 0]: сдвиг в любую сторону невозможен.
    expect(translateSelectionInGrid(next, selection, -100, 0)).toBe(next);
    expect(translateSelectionInGrid(next, selection, 100, 0)).toBe(next);
    // По Y сдвиг возможен и одинаков для обоих, X не меняется.
    const down = translateSelectionInGrid(next, selection, 5, 2);
    expect(tokenX(down, left.id)).toBe(0);
    expect(tokenX(down, right.id)).toBe(22);
    expect(tokenY(down, left.id)).toBe(7);
    expect(tokenY(down, right.id)).toBe(7);
    expect(accepts(down)).toBe(true);
  });

  it('смешанное выделение: пересечение с примитивом ограничивает и токены', () => {
    const next = groupTokens(baseScene(), [T1.id, T2.id])!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [RECT.id],
      tokenIds: [T1.id, T2.id],
    };
    // RECT (20..24) у правого края: вправо сдвига нет ни у кого.
    const right = translateSelectionInGrid(next, selection, 100, 0);
    expect(right).toBe(next);
    // Влево: RECT может на 20, T1 — на 1, T2 — на 3; пересечение = 1.
    const left = translateSelectionInGrid(next, selection, -100, 0);
    expect(left.primitives[0]).toMatchObject({ x: 19 });
    expect(tokenX(left, T1.id)).toBe(0);
    expect(tokenX(left, T2.id)).toBe(2);
    expect(tokenX(left, T2.id) - tokenX(left, T1.id)).toBe(2);
    expect(accepts(left)).toBe(true);
  });

  it('шаг 0.5: дробный сдвиг округляется к полуклетке, нулевой — та же сцена', () => {
    const source = groupTokens(baseScene(), [T1.id, T2.id])!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id],
    };
    expect(translateSelectionInGrid(source, selection, 0, 0)).toBe(source);
    const half = translateSelectionInGrid(source, selection, 0.5, 0.5);
    expect(tokenX(half, T1.id)).toBe(1.5);
    expect(tokenY(half, T1.id)).toBe(2.5);
  });
});

describe('per-token инварианты в группе', () => {
  it('visible/showHp/opacity/HP и инициатива не зависят от группы', () => {
    const hidden = testToken({
      id: 'tk_0000000001',
      x: 1,
      y: 2,
      visible: false,
      showHp: false,
      opacity: 0.5,
      manualVitals: { current: 3, max: 9 },
    });
    const visible = testToken({
      id: 'tk_0000000002',
      x: 3,
      y: 2,
      visible: true,
      showHp: true,
    });
    const initiative = {
      enabled: true,
      round: 1,
      turnTokenId: visible.id,
      entries: [{ tokenId: visible.id, value: 14 }],
    };
    let next = addToken(addToken(scene(), hidden), visible);
    next = { ...next, initiative };
    next = groupTokens(next, [hidden.id, visible.id])!;
    expect(next.tokens[0]).toMatchObject({
      visible: false,
      showHp: false,
      opacity: 0.5,
      manualVitals: { current: 3, max: 9 },
    });
    expect(next.initiative).toEqual(initiative);
    const moved = translateSelectionInGrid(
      next,
      { kind: 'mixed', primitiveIds: [], tokenIds: [hidden.id, visible.id] },
      1,
      0,
    );
    expect(moved.tokens[0]).toMatchObject({ visible: false, showHp: false });
    expect(moved.tokens[1]).toMatchObject({ visible: true, showHp: true });
    expect(moved.initiative).toEqual(initiative);
    expect(accepts(moved)).toBe(true);
  });

  it('уникальность PC-листа проверяется per-token, группа её не обходит', () => {
    const pc = (id: string) =>
      testToken({
        id,
        kind: 'pc',
        x: 1,
        y: 1,
        label: 'Игрок',
        characterId: 'char_1',
        memberId: 'm_0000000001',
      });
    let next = addToken(
      addToken(scene(), pc('tk_0000000001')),
      pc('tk_0000000002'),
    );
    expect(() => parseSceneValue(next, null, true)).toThrow(
      'token.characterId is already linked to another pc token',
    );
    next = groupTokens(next, ['tk_0000000001', 'tk_0000000002'])!;
    expect(() => parseSceneValue(next, null, true)).toThrow(
      'token.characterId is already linked to another pc token',
    );
    // Разные листы в одной группе — валидны.
    const other = testToken({
      id: 'tk_0000000003',
      kind: 'pc',
      x: 3,
      y: 1,
      characterId: 'char_2',
      memberId: 'm_0000000002',
    });
    const ok = groupTokens(
      addToken(addToken(scene(), pc('tk_0000000001')), other),
      ['tk_0000000001', other.id],
    )!;
    expect(parseSceneValue(ok, null, true).tokens).toHaveLength(2);
  });

  it('ручек трансформации у токен-группы нет: transformTarget → null', () => {
    const grouped = groupTokens(baseScene(), [T1.id, T2.id])!;
    expect(
      transformTarget(grouped, {
        kind: 'mixed',
        primitiveIds: [],
        tokenIds: [T1.id, T2.id],
      }),
    ).toBeNull();
    expect(transformTarget(grouped, { kind: 'token', id: T1.id })).toBeNull();
  });
});
