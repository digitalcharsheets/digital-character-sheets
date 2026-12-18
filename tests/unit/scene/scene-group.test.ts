import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  duplicatePrimitives,
  expandSelectionToGroups,
  groupPrimitives,
  insertPrimitives,
  makeLabel,
  makePath,
  makeRect,
  makeToken,
  mergePrimitives,
  parseSceneValue,
  primitiveWorldBounds,
  pruneSingletonGroups,
  removePrimitive,
  resolvePrimitiveGroupSelection,
  rotateTarget,
  subtractPrimitives,
  transformTarget,
  ungroupPrimitives,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Группы примитивов: `groupId` — плоское поле форм/меток, без отдельного
 * списка групп. Проверяются клик/расширение выделения, group/ungroup,
 * очистка одиночек, дубликаты/вставка с новыми id групп, удаление и
 * булевы операции. Токены в группы не входят.
 */

const GROUP_RE = /^grp_[0-9A-HJKMNP-TV-Z]{10}$/;

const A = makeRect(GRID, { x: 1, y: 1 }, { x: 4, y: 4 }, 'floor')!;
const B = makeRect(GRID, { x: 6, y: 1 }, { x: 9, y: 4 }, 'floor')!;
const C = makeRect(GRID, { x: 11, y: 1 }, { x: 14, y: 4 }, 'wall')!;
const D = makeRect(GRID, { x: 16, y: 1 }, { x: 19, y: 4 }, 'wall')!;
/** Перекрывает A: объединение/вычитание даёт один полигон. */
const E = makeRect(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'floor')!;
const LABEL = makeLabel(GRID, { x: 3, y: 8 }, 'Метка');
const PATH = makePath(
  GRID,
  [
    { x: 2, y: 10 },
    { x: 8, y: 11 },
  ],
  {
    role: 'wall',
    closed: false,
  },
);
const TOKEN = makeToken(GRID, { x: 20, y: 10 }, { label: 'Страж' });

function baseScene(): SceneRecord {
  let next = scene();
  for (const primitive of [A, B, C, D, E, LABEL, PATH]) {
    next = addPrimitive(next, primitive);
  }
  return addToken(next, TOKEN);
}

const groupOf = (record: SceneRecord, id: string): string | undefined =>
  record.primitives.find((primitive) => primitive.id === id)?.groupId;

describe('resolvePrimitiveGroupSelection', () => {
  it('клик по участнику отдаёт всю группу, одиночный — только id', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, LABEL.id])!;
    expect(grouped).not.toBeNull();
    expect(resolvePrimitiveGroupSelection(grouped, A.id)).toEqual([
      A.id,
      LABEL.id,
    ]);
    expect(resolvePrimitiveGroupSelection(grouped, LABEL.id)).toEqual([
      A.id,
      LABEL.id,
    ]);
    expect(resolvePrimitiveGroupSelection(grouped, C.id)).toEqual([C.id]);
    expect(
      resolvePrimitiveGroupSelection(grouped, A.id, { single: true }),
    ).toEqual([A.id]);
    expect(resolvePrimitiveGroupSelection(grouped, 'sp_ZZZZZZZZZZ')).toEqual([
      'sp_ZZZZZZZZZZ',
    ]);
  });
});

describe('expandSelectionToGroups', () => {
  it('добавляет участников группы, сохраняя вид выделения и токены', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id])!;
    expect(
      expandSelectionToGroups(grouped, { kind: 'primitive', ids: [A.id] }),
    ).toEqual({ kind: 'primitive', ids: [A.id, B.id] });
    expect(
      expandSelectionToGroups(grouped, {
        kind: 'mixed',
        primitiveIds: [B.id],
        tokenIds: [TOKEN.id],
      }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [B.id, A.id],
      tokenIds: [TOKEN.id],
    });
    // Токены и пустое выделение не трогаются; без группы — та же ссылка.
    const tokenOnly = { kind: 'token' as const, id: TOKEN.id };
    expect(expandSelectionToGroups(grouped, tokenOnly)).toBe(tokenOnly);
    expect(expandSelectionToGroups(grouped, null)).toBeNull();
    const ungrouped = { kind: 'primitive' as const, ids: [C.id] };
    expect(expandSelectionToGroups(grouped, ungrouped)).toBe(ungrouped);
  });

  it('сохраняет порядок выбранных id и добавляет недостающих в порядке сцены', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, C.id, LABEL.id])!;
    expect(
      expandSelectionToGroups(grouped, {
        kind: 'primitive',
        ids: [C.id, B.id],
      }),
    ).toEqual({ kind: 'primitive', ids: [C.id, B.id, A.id, LABEL.id] });
  });
});

describe('groupPrimitives / ungroupPrimitives', () => {
  it('группирует формы, метки и кривые; токены игнорируются', () => {
    const source = baseScene();
    expect(groupPrimitives(source, [A.id])).toBeNull();
    expect(groupPrimitives(source, [A.id, TOKEN.id])).toBeNull();
    expect(groupPrimitives(source, [TOKEN.id])).toBeNull();

    const grouped = groupPrimitives(source, [
      A.id,
      B.id,
      LABEL.id,
      PATH.id,
      TOKEN.id,
    ])!;
    const groupId = groupOf(grouped, A.id)!;
    expect(groupId).toMatch(GROUP_RE);
    for (const primitive of [A, B, LABEL, PATH]) {
      expect(groupOf(grouped, primitive.id)).toBe(groupId);
    }
    expect(groupOf(grouped, C.id)).toBeUndefined();
    expect(groupOf(grouped, D.id)).toBeUndefined();
    // Исходная сцена не мутирована; результат проходит строгий разбор.
    expect(groupOf(source, A.id)).toBeUndefined();
    expect(
      parseSceneValue(grouped, null, true).primitives.filter(
        (primitive) => primitive.groupId === groupId,
      ),
    ).toHaveLength(4);
  });

  it('переносит участников из старых групп, одиночные остатки чистятся', () => {
    let next = groupPrimitives(baseScene(), [A.id, B.id])!;
    next = groupPrimitives(next, [C.id, D.id])!;
    const firstGroup = groupOf(next, A.id)!;
    const secondGroup = groupOf(next, C.id)!;
    expect(firstGroup).not.toBe(secondGroup);

    const regrouped = groupPrimitives(next, [B.id, C.id])!;
    const newGroup = groupOf(regrouped, B.id)!;
    expect(newGroup).toMatch(GROUP_RE);
    expect(newGroup).not.toBe(firstGroup);
    expect(newGroup).not.toBe(secondGroup);
    expect(groupOf(regrouped, C.id)).toBe(newGroup);
    // От старых групп осталось по одному участнику — группа снята.
    expect(groupOf(regrouped, A.id)).toBeUndefined();
    expect(groupOf(regrouped, D.id)).toBeUndefined();
    expect(
      regrouped.primitives.filter(
        (primitive) => primitive.groupId !== undefined,
      ),
    ).toHaveLength(2);
  });

  it('повторная группировка полного состава — no-op', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id])!;
    expect(groupPrimitives(grouped, [A.id, B.id])).toBe(grouped);
    // Тот же состав в другом порядке — тоже no-op.
    expect(groupPrimitives(grouped, [B.id, A.id])).toBe(grouped);
  });

  it('ungroup снимает groupId у всех участников затронутых групп', () => {
    let next = groupPrimitives(baseScene(), [A.id, B.id, LABEL.id])!;
    next = groupPrimitives(next, [C.id, D.id])!;
    const ungrouped = ungroupPrimitives(next, [A.id]);
    expect(groupOf(ungrouped, A.id)).toBeUndefined();
    expect(groupOf(ungrouped, B.id)).toBeUndefined();
    expect(groupOf(ungrouped, LABEL.id)).toBeUndefined();
    // Вторая группа не задета.
    expect(groupOf(ungrouped, C.id)).toBe(groupOf(next, C.id));
    expect(groupOf(ungrouped, D.id)).toBe(groupOf(next, D.id));

    // Выделение без групп — сцена без изменений.
    expect(ungroupPrimitives(next, [PATH.id])).toBe(next);
    expect(ungroupPrimitives(next, [TOKEN.id])).toBe(next);
  });
});

describe('pruneSingletonGroups и удаление', () => {
  it('снимает groupId у одиночек и не трогает настоящие группы', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id])!;
    const singleton = {
      ...grouped,
      primitives: grouped.primitives.map((primitive) =>
        primitive.id === C.id
          ? { ...primitive, groupId: 'grp_0123456789' }
          : primitive,
      ),
    };
    const pruned = pruneSingletonGroups(singleton);
    expect(groupOf(pruned, C.id)).toBeUndefined();
    expect(groupOf(pruned, A.id)).toBe(groupOf(grouped, A.id));
    expect(groupOf(pruned, B.id)).toBe(groupOf(grouped, B.id));
    expect(pruneSingletonGroups(grouped)).toBe(grouped);
  });

  it('удаление участника группы чистит одиночный остаток', () => {
    const pair = groupPrimitives(baseScene(), [A.id, B.id])!;
    const afterPair = removePrimitive(pair, A.id);
    expect(groupOf(afterPair, B.id)).toBeUndefined();

    const triple = groupPrimitives(baseScene(), [A.id, B.id, C.id])!;
    const afterTriple = removePrimitive(triple, A.id);
    expect(groupOf(afterTriple, B.id)).toBe(groupOf(triple, B.id));
    expect(groupOf(afterTriple, C.id)).toBe(groupOf(triple, B.id));
  });
});

describe('дубликаты и вставка из буфера', () => {
  it('копии группы получают новый groupId, метка копируется вместе с группой', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id, LABEL.id])!;
    const sourceGroup = groupOf(grouped, A.id)!;
    const { scene: next, ids } = duplicatePrimitives(grouped, [
      A.id,
      B.id,
      LABEL.id,
    ]);
    expect(ids).toHaveLength(3);
    const copyGroup = groupOf(next, ids[0])!;
    expect(copyGroup).toMatch(GROUP_RE);
    expect(copyGroup).not.toBe(sourceGroup);
    for (const id of ids) expect(groupOf(next, id)).toBe(copyGroup);
    // Исходная группа не изменилась и не слилась с копией.
    expect(groupOf(next, A.id)).toBe(sourceGroup);
    expect(
      next.primitives.some(
        (primitive) => primitive.kind === 'label' && primitive.id === ids[2],
      ),
    ).toBe(true);
  });

  it('копия одного участника группы не создаёт одиночную группу', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id])!;
    const { scene: next, ids } = duplicatePrimitives(grouped, [A.id]);
    expect(groupOf(next, ids[0])).toBeUndefined();
    expect(groupOf(next, A.id)).toBe(groupOf(grouped, A.id));
    expect(groupOf(next, B.id)).toBe(groupOf(grouped, B.id));
  });

  it('две группы в одном дубликате получают два разных новых id', () => {
    let next = groupPrimitives(baseScene(), [A.id, B.id])!;
    next = groupPrimitives(next, [C.id, D.id])!;
    const first = groupOf(next, A.id)!;
    const second = groupOf(next, C.id)!;
    const { scene: duplicated, ids } = duplicatePrimitives(next, [
      A.id,
      B.id,
      C.id,
      D.id,
    ]);
    const copyFirst = groupOf(duplicated, ids[0])!;
    const copySecond = groupOf(duplicated, ids[2])!;
    expect(copyFirst).toMatch(GROUP_RE);
    expect(copySecond).toMatch(GROUP_RE);
    expect(copyFirst).not.toBe(copySecond);
    expect(copyFirst).not.toBe(first);
    expect(copySecond).not.toBe(second);
    expect(groupOf(duplicated, ids[1])).toBe(copyFirst);
    expect(groupOf(duplicated, ids[3])).toBe(copySecond);
  });

  it('вставка из буфера ремапит группы пачки и не создаёт одиночек', () => {
    const grouped = groupPrimitives(baseScene(), [A.id, B.id])!;
    const sourceGroup = groupOf(grouped, A.id)!;
    // Буфер хранит примитивы сцены, то есть уже с groupId.
    const buffered = grouped.primitives.filter(
      (primitive) => primitive.id === A.id || primitive.id === B.id,
    );
    const { scene: next, ids } = insertPrimitives(grouped, buffered);
    expect(ids).toHaveLength(2);
    const copyGroup = groupOf(next, ids[0])!;
    expect(copyGroup).toMatch(GROUP_RE);
    expect(copyGroup).not.toBe(sourceGroup);
    expect(groupOf(next, ids[1])).toBe(copyGroup);

    const partial = insertPrimitives(grouped, [buffered[0]]);
    expect(groupOf(partial.scene, partial.ids[0])).toBeUndefined();
  });
});

describe('булевы операции и группы', () => {
  it('результат наследует группу верхней фигуры, одиночки чистятся', () => {
    // Группа из трёх: две перекрывающиеся объединяем, метка остаётся —
    // результат наследует группу, и она не распадается.
    let next = groupPrimitives(baseScene(), [A.id, E.id, LABEL.id])!;
    const groupId = groupOf(next, A.id)!;
    next = mergePrimitives(next, [A.id, E.id])!;
    const merged = next.primitives.find(
      (primitive) => primitive.kind === 'polygon' && primitive.groupId,
    )!;
    expect(merged.groupId).toBe(groupId);
    expect(groupOf(next, LABEL.id)).toBe(groupId);

    // Группа из двух: после объединения результат один — группа растворяется.
    const pair = groupPrimitives(baseScene(), [A.id, E.id])!;
    const mergedPair = mergePrimitives(pair, [A.id, E.id])!;
    expect(
      mergedPair.primitives.every(
        (primitive) => primitive.groupId === undefined,
      ),
    ).toBe(true);

    // Вычитание внутри группы из двух — тоже один результат без группы.
    const subtracted = subtractPrimitives(pair, [A.id, E.id])!;
    expect(
      subtracted.primitives.every(
        (primitive) => primitive.groupId === undefined,
      ),
    ).toBe(true);
  });
});

describe('группа после трансформации', () => {
  const byId = (record: SceneRecord, id: string) =>
    record.primitives.find((primitive) => primitive.id === id)!;

  it('поворот: groupId сохранён; разгруппировка оставляет матрицы и мир; копия переносит матрицы', () => {
    const first = {
      ...makeRect(GRID, { x: 10, y: 7 }, { x: 12, y: 9 }, 'floor')!,
      id: 'sp_GGGGGGGGGG',
    };
    const second = {
      ...makeRect(GRID, { x: 12, y: 7 }, { x: 14, y: 9 }, 'floor')!,
      id: 'sp_HHHHHHHHHH',
    };
    const grouped = groupPrimitives(
      addPrimitive(addPrimitive(scene(), first), second),
      [first.id, second.id],
    )!;
    const groupId = groupOf(grouped, first.id)!;
    const selection: SceneSelection = {
      kind: 'primitive',
      ids: [first.id, second.id],
    };
    const target = transformTarget(grouped, selection);
    expect(target?.kind).toBe('group');
    const rotated = rotateTarget(grouped, target!, 90);
    // P = (12, 8): D = [0, 1, -1, 0, 20, -4]; M_i' = D ∘ M_i.
    for (const id of [first.id, second.id]) {
      expect(groupOf(rotated, id)).toBe(groupId);
      expect(byId(rotated, id).matrix).toEqual([0, 1, -1, 0, 20, -4]);
    }

    const before = primitiveWorldBounds(byId(rotated, first.id));
    const ungrouped = ungroupPrimitives(rotated, [first.id, second.id]);
    for (const id of [first.id, second.id]) {
      expect(groupOf(ungrouped, id)).toBeUndefined();
      expect(byId(ungrouped, id).matrix).toEqual(byId(rotated, id).matrix);
    }
    expect(primitiveWorldBounds(byId(ungrouped, first.id))).toEqual(before);

    // Копия группы: новый groupId, матрицы сдвинуты в мире (e/f + 0.5).
    const { scene: copied, ids } = duplicatePrimitives(rotated, [
      first.id,
      second.id,
    ]);
    const copyGroup = groupOf(copied, ids[0])!;
    expect(copyGroup).not.toBe(groupId);
    expect(groupOf(copied, ids[1])).toBe(copyGroup);
    for (const [sourceId, copyId] of [
      [first.id, ids[0]],
      [second.id, ids[1]],
    ] as const) {
      const sourceMatrix = byId(rotated, sourceId).matrix!;
      const copyMatrix = byId(copied, copyId).matrix!;
      expect(copyMatrix.slice(0, 4)).toEqual(sourceMatrix.slice(0, 4));
      expect(copyMatrix[4]).toBeCloseTo(sourceMatrix[4] + 0.5, 6);
      expect(copyMatrix[5]).toBeCloseTo(sourceMatrix[5] + 0.5, 6);
    }
  });
});
