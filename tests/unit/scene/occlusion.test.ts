import { describe, expect, it } from 'vitest';

import {
  clipPolygonToConvex,
  flatTokenOrder,
  footprintOverlap,
  polygonArea,
  polygonIntersectionArea,
  rectOverlapArea,
  rectToPolygon,
  resolveFocusTokenIds,
  tokenAtPoint,
  tokensAtPoint,
  type OcclusionPoint,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE OCCLUSION GEOMETRY ───────────────────────────────────
 * Чистая геометрия перекрытий (D68) и порядок flat-токенов: пересечения
 * многоугольников/квадратов, top-first порядок клика и фокус. Модель
 * cutaway/ghost/focus/dim для диорамы и flat — в `occlusion-model.test.ts`.
 */

function token(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

describe('occlusion: геометрия пересечений', () => {
  it('площадь многоугольника и пересечение с выпуклым отсекателем', () => {
    expect(
      polygonArea(rectToPolygon({ x: 0, y: 0, width: 10, height: 10 })),
    ).toBe(100);
    expect(
      polygonArea([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 0, y: 3 },
      ]),
    ).toBe(6);

    const clip = rectToPolygon({ x: 0, y: 0, width: 10, height: 10 });
    const subject = rectToPolygon({ x: 5, y: 5, width: 10, height: 10 });
    expect(polygonIntersectionArea(subject, clip)).toBeCloseTo(25, 6);
    // Порядок обхода отсекателя не важен: SH ориентирует его сам.
    expect(polygonIntersectionArea(subject, [...clip].reverse())).toBeCloseTo(
      25,
      6,
    );
    // Пересечение вне bbox отсекателя — ноль, без лишнего клиппинга.
    expect(
      polygonIntersectionArea(
        rectToPolygon({ x: 20, y: 20, width: 5, height: 5 }),
        clip,
      ),
    ).toBe(0);

    // Пересечение с выпуклым quad'ом стены: полоса 20×10 внутри карточки 40×40.
    const card = rectToPolygon({ x: 0, y: 0, width: 40, height: 40 });
    const face: OcclusionPoint[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(polygonIntersectionArea(card, face)).toBeCloseTo(200, 6);
    expect(clipPolygonToConvex(card, face).length).toBe(4);
  });

  it('rectOverlapArea и footprintOverlap считают долю от заднего токена', () => {
    expect(
      rectOverlapArea(
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 5, y: 5, width: 10, height: 10 },
      ),
    ).toBe(25);
    expect(
      rectOverlapArea(
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 10, y: 0, width: 10, height: 10 },
      ),
    ).toBe(0);

    // Пара из фикстуры: (9;8) и (9.5;8) — полклетки по X при общей высоте.
    expect(
      footprintOverlap({ x: 9, y: 8, size: 1 }, { x: 9.5, y: 8, size: 1 }),
    ).toBeCloseTo(0.5, 6);
    expect(
      footprintOverlap({ x: 9, y: 8, size: 1 }, { x: 12, y: 8, size: 1 }),
    ).toBe(0);
    // Задний size 2 (площадь 4): пересечение 1×2 = 2 → 0.5.
    expect(
      footprintOverlap({ x: 0, y: 0, size: 2 }, { x: 1, y: 0, size: 2 }),
    ).toBeCloseTo(0.5, 6);
    // Касание краем — не перекрытие.
    expect(
      footprintOverlap({ x: 0, y: 0, size: 1 }, { x: 1, y: 0, size: 1 }),
    ).toBe(0);
  });
});

describe('occlusion: фокус и порядок flat-токенов', () => {
  it('resolveFocusTokenIds: фокус, затем hovered, без дублей и неизвестных', () => {
    expect(resolveFocusTokenIds(['a', 'b', 'c'], ['c'], 'a')).toEqual([
      'c',
      'a',
    ]);
    expect(resolveFocusTokenIds(['a', 'b', 'c'], ['b'], 'b')).toEqual(['b']);
    expect(resolveFocusTokenIds(['a', 'b'], ['ghost'], null)).toEqual([]);
    expect(resolveFocusTokenIds(['a', 'b'], null, 'a')).toEqual(['a']);
    expect(resolveFocusTokenIds(['a', 'b'], ['b', 'a'], 'a')).toEqual([
      'b',
      'a',
    ]);
  });

  it('tokensAtPoint: top-first по базе, центру и id; края включительно; размер учтён', () => {
    const scene = makeTestScene({
      tokens: [
        token({ id: 'tk_a', x: 9, y: 8 }),
        token({ id: 'tk_b', x: 9.5, y: 8 }),
        token({ id: 'tk_far', x: 2, y: 2 }),
      ],
    });
    // Оба токена накрывают (9.7; 8.7); база y+size равна, решает центр по X.
    expect(
      tokensAtPoint(scene, { x: 9.7, y: 8.7 }).map((item) => item.id),
    ).toEqual(['tk_b', 'tk_a']);
    expect(tokenAtPoint(scene, { x: 9.7, y: 8.7 })?.id).toBe('tk_b');

    // База важнее центра: (3;1.5) имеет базу 2.5 и рисуется раньше, хотя его
    // центр по X правее; верхний — (2;2) с базой 3.
    const baseTie = makeTestScene({
      tokens: [
        token({ id: 'tk_left', x: 2, y: 2 }),
        token({ id: 'tk_right', x: 3, y: 1.5 }),
      ],
    });
    expect(
      tokensAtPoint(baseTie, { x: 3, y: 2.2 }).map((item) => item.id),
    ).toEqual(['tk_left', 'tk_right']);

    // Равная база — решает центр по X: (3;2) рисуется позже (2;2), хотя id
    // у него меньше; top-first = обратный к порядку отрисовки.
    const centerTie = makeTestScene({
      tokens: [
        token({ id: 'tk_z', x: 2, y: 2 }),
        token({ id: 'tk_a', x: 3, y: 2 }),
      ],
    });
    expect(
      tokensAtPoint(centerTie, { x: 3, y: 2.5 }).map((item) => item.id),
    ).toEqual(['tk_a', 'tk_z']);

    // Полное равенство базы и центра — по id: top-first = обратный к asc.
    const same = makeTestScene({
      tokens: [
        token({ id: 'tk_1', x: 4, y: 4 }),
        token({ id: 'tk_2', x: 4, y: 4 }),
      ],
    });
    expect(
      tokensAtPoint(same, { x: 4.5, y: 4.5 }).map((item) => item.id),
    ).toEqual(['tk_2', 'tk_1']);

    // Края включительно, размер 2×2 учитывается.
    const big = makeTestScene({
      tokens: [token({ id: 'tk_big', x: 2, y: 2, size: 2 })],
    });
    expect(tokensAtPoint(big, { x: 2, y: 2 })).toHaveLength(1);
    expect(tokensAtPoint(big, { x: 4, y: 4 })).toHaveLength(1);
    expect(tokensAtPoint(big, { x: 4.1, y: 3 })).toHaveLength(0);
    expect(tokensAtPoint(big, { x: 3, y: 1.9 })).toHaveLength(0);
  });

  it('flatTokenOrder: база y+size, затем x+size/2, затем id', () => {
    const ordered = flatTokenOrder([
      { id: 'tk_c', x: 4, y: 4, size: 1 },
      { id: 'tk_b', x: 3, y: 1, size: 1 },
      { id: 'tk_a', x: 2, y: 2, size: 1 },
    ]);
    // Базы: tk_b 2 < tk_a 3 < tk_c 5; порядок входа и id на это не влияют.
    expect(ordered.map((item) => item.id)).toEqual(['tk_b', 'tk_a', 'tk_c']);
  });
});
