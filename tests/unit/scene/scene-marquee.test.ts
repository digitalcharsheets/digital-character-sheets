import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  clampMarqueePoint,
  invertSceneSelection,
  makeRect,
  makeToken,
  marqueeRect,
  resolveMarqueeSelection,
  selectAllSelection,
  selectionFromIds,
  subtractSelection,
  unionSelection,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE MARQUEE ──────────────────────────────────────────────
 * Чистые helpers рамки выделения: сырые (без снапа) точки старта/текущей,
 * объединение и вычитание выделения с сохранением вида, «выбрать всё» и
 * инверсия. Канвас и тулбар только вызывают их и рисуют результат.
 */

const RECT_A = 'sp_AAAAAAAAAA';
const RECT_B = 'sp_BBBBBBBBBB';
const TOKEN_A = 'tk_AAAAAAAAAA';
const TOKEN_B = 'tk_BBBBBBBBBB';

function sceneWithObjects(): SceneRecord {
  const rectA = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: RECT_A,
  };
  const rectB = {
    ...makeRect(TEST_SCENE_GRID, { x: 10, y: 2 }, { x: 12, y: 4 }, 'wall')!,
    id: RECT_B,
  };
  const tokenA = {
    ...makeToken(TEST_SCENE_GRID, { x: 6, y: 6 }, { label: 'Guard' }),
    id: TOKEN_A,
  };
  const tokenB = {
    ...makeToken(
      TEST_SCENE_GRID,
      { x: 14, y: 6 },
      {
        label: 'Guide',
        kind: 'npc',
        size: 2,
      },
    ),
    id: TOKEN_B,
  };
  return addToken(
    addToken(addPrimitive(addPrimitive(makeTestScene(), rectA), rectB), tokenA),
    tokenB,
  );
}

const ALL: SceneSelection = {
  kind: 'mixed',
  primitiveIds: [RECT_A, RECT_B],
  tokenIds: [TOKEN_A, TOKEN_B],
};

describe('сырые точки рамки', () => {
  it('не снапят координаты курсора и клэмпят только по границам карты', () => {
    expect(clampMarqueePoint({ x: 2.25, y: 3.75 }, TEST_SCENE_GRID)).toEqual({
      x: 2.25,
      y: 3.75,
    });
    expect(clampMarqueePoint({ x: -1.5, y: 99 }, TEST_SCENE_GRID)).toEqual({
      x: 0,
      y: 16,
    });
  });

  it('marqueeRect сохраняет дробные координаты и не выходит за сетку', () => {
    expect(
      marqueeRect({ x: 2.25, y: 2.75 }, { x: 6.75, y: 4.25 }, TEST_SCENE_GRID),
    ).toEqual({ x: 2.25, y: 2.75, w: 4.5, h: 1.5 });
    expect(
      marqueeRect({ x: 20, y: 10 }, { x: 30, y: 20 }, TEST_SCENE_GRID),
    ).toEqual({ x: 20, y: 10, w: 4, h: 6 });
    // Обратный ход мыши нормализует рамку тем же клэмпом.
    expect(
      marqueeRect({ x: 6.75, y: 4.25 }, { x: 2.25, y: 2.75 }, TEST_SCENE_GRID),
    ).toEqual({ x: 2.25, y: 2.75, w: 4.5, h: 1.5 });
  });
});

describe('сборка выделения', () => {
  it('сохраняет одиночные виды и mixed для смеси', () => {
    expect(selectionFromIds([], [])).toBeNull();
    expect(selectionFromIds([RECT_A], [])).toEqual({
      kind: 'primitive',
      ids: [RECT_A],
    });
    expect(selectionFromIds([RECT_A, RECT_B], [])).toEqual({
      kind: 'primitive',
      ids: [RECT_A, RECT_B],
    });
    expect(selectionFromIds([], [TOKEN_A])).toEqual({
      kind: 'token',
      id: TOKEN_A,
    });
    expect(selectionFromIds([], [TOKEN_A, TOKEN_B])).toEqual({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [TOKEN_A, TOKEN_B],
    });
    expect(selectionFromIds([RECT_A], [TOKEN_A])).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
  });

  it('selectAllSelection собирает все примитивы и токены', () => {
    expect(selectAllSelection(sceneWithObjects())).toEqual(ALL);
    expect(selectAllSelection(makeTestScene())).toBeNull();
  });

  it('invertSceneSelection дополняет выделение до всех объектов', () => {
    const scene = sceneWithObjects();
    expect(invertSceneSelection(scene, null)).toEqual(ALL);
    expect(invertSceneSelection(scene, ALL)).toBeNull();
    expect(
      invertSceneSelection(scene, { kind: 'primitive', ids: [RECT_A] }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_B],
      tokenIds: [TOKEN_A, TOKEN_B],
    });
    expect(invertSceneSelection(scene, { kind: 'token', id: TOKEN_A })).toEqual(
      {
        kind: 'mixed',
        primitiveIds: [RECT_A, RECT_B],
        tokenIds: [TOKEN_B],
      },
    );
    // Чужие id из устаревшего выделения не считаются выбранными объектами.
    expect(
      invertSceneSelection(scene, {
        kind: 'primitive',
        ids: ['sp_ZZZZZZZZZZ'],
      }),
    ).toEqual(ALL);
  });
});

describe('объединение и вычитание выделения', () => {
  it('unionSelection добавляет объекты к текущему выделению без дублей', () => {
    expect(unionSelection(null, { kind: 'primitive', ids: [RECT_A] })).toEqual({
      kind: 'primitive',
      ids: [RECT_A],
    });
    expect(
      unionSelection(
        { kind: 'primitive', ids: [RECT_B] },
        { kind: 'primitive', ids: [RECT_A] },
      ),
    ).toEqual({ kind: 'primitive', ids: [RECT_B, RECT_A] });
    expect(
      unionSelection(
        { kind: 'primitive', ids: [RECT_A] },
        { kind: 'mixed', primitiveIds: [RECT_A], tokenIds: [TOKEN_A] },
      ),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
    expect(
      unionSelection(
        { kind: 'token', id: TOKEN_A },
        { kind: 'mixed', primitiveIds: [RECT_A], tokenIds: [TOKEN_A] },
      ),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
  });

  it('unionSelection с пустой прибавкой сохраняет текущее выделение и его вид', () => {
    const current: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    };
    expect(unionSelection(current, null)).toBe(current);
    expect(unionSelection({ kind: 'token', id: TOKEN_A }, null)).toEqual({
      kind: 'token',
      id: TOKEN_A,
    });
  });

  it('subtractSelection вычитает объекты и пересчитывает вид остатка', () => {
    expect(
      subtractSelection(ALL, {
        kind: 'mixed',
        primitiveIds: [RECT_A],
        tokenIds: [TOKEN_A],
      }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_B],
      tokenIds: [TOKEN_B],
    });
    // Остался один токен: mixed схлопывается в token.
    expect(
      subtractSelection(
        { kind: 'mixed', primitiveIds: [RECT_A], tokenIds: [TOKEN_A] },
        { kind: 'primitive', ids: [RECT_A] },
      ),
    ).toEqual({ kind: 'token', id: TOKEN_A });
    // Осталась одна фигура: mixed схлопывается в primitive.
    expect(
      subtractSelection(
        { kind: 'mixed', primitiveIds: [RECT_A], tokenIds: [TOKEN_A] },
        { kind: 'token', id: TOKEN_A },
      ),
    ).toEqual({ kind: 'primitive', ids: [RECT_A] });
    expect(subtractSelection(ALL, ALL)).toBeNull();
    expect(subtractSelection({ kind: 'token', id: TOKEN_A }, ALL)).toBeNull();
    expect(subtractSelection(null, ALL)).toBeNull();
  });

  it('subtractSelection с пустым вычитаемым сохраняет текущее выделение', () => {
    const current: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [TOKEN_A, TOKEN_B],
    };
    expect(subtractSelection(current, null)).toBe(current);
    expect(
      subtractSelection({ kind: 'primitive', ids: [RECT_A] }, null),
    ).toEqual({ kind: 'primitive', ids: [RECT_A] });
  });
});

describe('итог рамки по модификаторам', () => {
  const scene = sceneWithObjects();
  // Рамка захватывает только RECT_A и TOKEN_A.
  const overA = { start: { x: 1.5, y: 1.5 }, current: { x: 7.5, y: 7.5 } };

  it('без модификаторов заменяет выделение попавшими объектами', () => {
    const current: SceneSelection = { kind: 'primitive', ids: [RECT_B] };
    expect(resolveMarqueeSelection(scene, current, overA)).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
    expect(resolveMarqueeSelection(scene, current, overA, {})).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
  });

  it('Shift добавляет попавшее к текущему выделению', () => {
    expect(
      resolveMarqueeSelection(
        scene,
        { kind: 'primitive', ids: [RECT_B] },
        overA,
        { shiftKey: true },
      ),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_B, RECT_A],
      tokenIds: [TOKEN_A],
    });
    expect(
      resolveMarqueeSelection(scene, null, overA, { shiftKey: true }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A],
      tokenIds: [TOKEN_A],
    });
  });

  it('Alt вычитает попавшее из текущего выделения', () => {
    expect(
      resolveMarqueeSelection(scene, ALL, overA, { altKey: true }),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_B],
      tokenIds: [TOKEN_B],
    });
    expect(
      resolveMarqueeSelection(
        scene,
        { kind: 'primitive', ids: [RECT_A] },
        overA,
        { altKey: true },
      ),
    ).toBeNull();
  });

  it('пустая рамка: замена даёт null, Shift и Alt сохраняют текущее выделение', () => {
    const empty = { start: { x: 20, y: 12 }, current: { x: 22, y: 14 } };
    expect(resolveMarqueeSelection(scene, ALL, empty)).toBeNull();
    expect(
      resolveMarqueeSelection(scene, ALL, empty, { shiftKey: true }),
    ).toEqual(ALL);
    expect(
      resolveMarqueeSelection(scene, { kind: 'token', id: TOKEN_A }, empty, {
        altKey: true,
      }),
    ).toEqual({ kind: 'token', id: TOKEN_A });
  });

  it('старт рамки не снапится: касание края фигуры сырой точкой ловит её', () => {
    // RECT_A занимает x 2…4; старт 3.75 — внутри фигуры по X. Со снапом
    // старт стал бы 4 и рамка уже не пересекла бы RECT_A.
    const raw = { start: { x: 3.75, y: 2.25 }, current: { x: 4.25, y: 3.25 } };
    expect(resolveMarqueeSelection(scene, null, raw)).toEqual({
      kind: 'primitive',
      ids: [RECT_A],
    });
    const snapped = {
      start: { x: 4, y: 2.5 },
      current: { x: 4.25, y: 3.25 },
    };
    expect(resolveMarqueeSelection(scene, null, snapped)).toBeNull();
  });

  it('рамка поверх объектов и за границей карты клэмпится', () => {
    const outside = { start: { x: -5, y: -5 }, current: { x: 5.25, y: 5.25 } };
    expect(resolveMarqueeSelection(scene, null, outside)).toEqual({
      kind: 'primitive',
      ids: [RECT_A],
    });
  });
});
