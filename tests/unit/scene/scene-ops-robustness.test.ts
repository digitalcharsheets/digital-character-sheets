import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  advanceInitiative,
  enableSceneInitiative,
  linkTokenToSheet,
  makeRect,
  makeToken,
  parseSceneValue,
  primitiveAtPoint,
  setInitiativeRound,
  setInitiativeTurn,
  updateShapeOpacity,
  updateToken,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('операции не портят документ', () => {
  it('opacity фигуры: NaN/Infinity не попадают в документ', () => {
    const rect = makeRect(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!;
    const source = addPrimitive(scene(), rect);
    expect(
      updateShapeOpacity(source, rect.id, Number.NaN).primitives[0],
    ).toMatchObject({ opacity: 1 });
    expect(
      updateShapeOpacity(source, rect.id, Number.POSITIVE_INFINITY)
        .primitives[0],
    ).toMatchObject({ opacity: 1 });
    expect(
      updateShapeOpacity(source, rect.id, Number.NEGATIVE_INFINITY)
        .primitives[0],
    ).toMatchObject({ opacity: 1 });
    const clamped = updateShapeOpacity(source, rect.id, 0.5);
    expect(parseSceneValue(clamped, null, true).primitives[0]).toMatchObject({
      opacity: 0.5,
    });
  });

  it('попадание в полигон с повторяющейся вершиной видит все рёбра', () => {
    // Две одинаковые первые вершины: старый поиск по indexOf терял ребро
    // (2;2) → (10;2), и клик по его середине не выбирал фигуру.
    const polygon = {
      id: 'sp_AAAAAAAAAA',
      kind: 'polygon' as const,
      role: 'floor' as const,
      opacity: 1,
      points: [
        { x: 2, y: 2 },
        { x: 2, y: 2 },
        { x: 10, y: 2 },
        { x: 10, y: 10 },
        { x: 2, y: 10 },
      ],
    };
    const source = addPrimitive(scene(), polygon);
    expect(primitiveAtPoint(source, { x: 6, y: 2 }, 0.25)?.id).toBe(polygon.id);
    expect(primitiveAtPoint(source, { x: 6, y: 6 }, 0.25)?.id).toBe(polygon.id);
    expect(primitiveAtPoint(source, { x: 15, y: 15 }, 0.25)).toBeNull();
  });

  it('memberId снимается при смене вида и привязке не-PC токена', () => {
    const pc = makeToken(
      GRID,
      { x: 2, y: 2 },
      {
        label: 'PC',
        kind: 'pc',
        memberId: 'm_abcdefghijklmnop',
        characterId: 'ch_pc123',
      },
    );
    const source = addToken(scene(), pc);

    const relinked = linkTokenToSheet(source, pc.id, {
      kind: 'enemy',
      characterId: 'ch_enemy123',
    });
    expect(relinked.tokens[0]).toMatchObject({
      characterId: 'ch_enemy123',
    });
    expect(relinked.tokens[0]).not.toHaveProperty('memberId');

    const switched = updateToken(source, pc.id, { kind: 'enemy' });
    expect(switched.tokens[0]).not.toHaveProperty('memberId');
    // Обычная правка PC-токена владельца не теряет.
    expect(
      updateToken(source, pc.id, { label: 'PC (новое)' }).tokens[0],
    ).toMatchObject({ memberId: 'm_abcdefghijklmnop' });
    expect(parseSceneValue(relinked, null, true).tokens[0]).not.toHaveProperty(
      'memberId',
    );
  });

  it('раунд инициативы не уходит за серверный предел 999', () => {
    const first = makeToken(GRID, { x: 2, y: 2 }, { label: 'A' });
    const second = makeToken(GRID, { x: 4, y: 2 }, { label: 'B' });
    let current = enableSceneInitiative(
      addToken(addToken(scene(), first), second),
      true,
    );
    current = setInitiativeTurn(current, second.id);
    current = setInitiativeRound(current, 999);
    const wrapped = advanceInitiative(current, 1);
    expect(wrapped.initiative?.round).toBe(999);
    expect(wrapped.initiative?.turnTokenId).toBe(first.id);
    // Сцена остаётся валидной для сервера, а не только для UI.
    expect(parseSceneValue(wrapped, null, true).initiative?.round).toBe(999);
  });
});
