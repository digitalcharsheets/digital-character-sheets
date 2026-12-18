import { describe, expect, it } from 'vitest';

import {
  closedPrimitiveIdsCrossedBySegment,
  isKnifeEligible,
  knifePrimitiveIdsCrossedBySegment,
  splitClosedPrimitivesByLine,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  expectKnifeGeometryFailure,
  expectKnifeOk,
  knifeScene,
  runKnife,
  windowAt,
} from '@tests/support/affine-knife';
import {
  arcPrimitive,
  ellipsePrimitive,
  labelPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  REFLECT_DIAG,
  REFLECT_X,
  ROTATE_30,
  ROTATE_90,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';
import { circlePath, point } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE AFFINE KNIFE: TARGETING & CANCEL ─────────────────────
 * Таргетинг ножа без выделения на трансформированных фигурах: замкнутые
 * ищутся по мировому контуру, стены и заливки — по мировым сегментам;
 * замкнутость/роль от `matrix` не зависят. Плюс пустое выделение/промах,
 * `window`-цели (дырка не задевается) и отмена без частичных правок, когда
 * мировой результат не проходит strict.
 */

const ELLIPSE_ID = 'sp_0000000002';
const RECT_ID = 'sp_0000000001';
const ARC_ID = 'sp_0000000003';
const POLYLINE_ID = 'sp_0000000006';

describe('Таргетинг без выделения на matrix-фигурах', () => {
  it('повёрнутые эллипс, rect-стена, открытая дуга и polyline: замкнутые vs все цели', () => {
    const ellipse = ellipsePrimitive({
      id: ELLIPSE_ID,
      matrix: ROTATE_30,
      role: 'water',
    });
    const rect = rectPrimitive({
      id: RECT_ID,
      matrix: ROTATE_30,
      role: 'wall',
    });
    const arc = arcPrimitive({ id: ARC_ID, matrix: ROTATE_30, role: 'wall' });
    const polyline = polylinePrimitive({
      id: POLYLINE_ID,
      matrix: ROTATE_30,
      role: 'wall',
    });
    const scene = knifeScene(ellipse, rect, arc, polyline);
    // Вертикаль x = 10 пересекает все четыре мировых образа.
    const a = point(10, 0);
    const b = point(10, 16);
    // Замкнутые: эллипс-заливка и rect-стена; открытые дуга/polyline — нет.
    expect(closedPrimitiveIdsCrossedBySegment(scene, a, b)).toEqual([
      ellipse.id,
      rect.id,
    ]);
    // Split: замкнутые плюс открытые стены (по мировым сегментам).
    expect(knifePrimitiveIdsCrossedBySegment(scene, a, b)).toEqual([
      ellipse.id,
      rect.id,
      arc.id,
      polyline.id,
    ]);
    // Window: стены (включая открытые) и заливки.
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, a, b, { mode: 'window' }),
    ).toEqual([ellipse.id, rect.id, arc.id, polyline.id]);
    // Пустое выделение: UI берёт пересечённые; разрез по ним срабатывает.
    const targets = knifePrimitiveIdsCrossedBySegment(scene, a, b);
    const result = splitClosedPrimitivesByLine(scene, targets, a, b);
    expectKnifeOk(result);
    expect(result!.cutIds).toHaveLength(4);
  });

  it('отражённые/скошенные фигуры: полигон с дыркой, дуга и круговая path-стена', () => {
    const polygon = polygonPrimitive({
      id: 'sp_0000000005',
      matrix: REFLECT_DIAG,
      role: 'hazard',
    });
    const arcFill = arcPrimitive({
      id: ARC_ID,
      matrix: REFLECT_X,
      closed: true,
      role: 'floor',
    });
    const circleWall = {
      ...circlePath('sp_0000000013', 8, 8, 3, { role: 'wall' }),
      matrix: SKEW_X,
    };
    const scene = knifeScene(polygon, arcFill, circleWall);

    // Вертикаль x = 12: только скошенная круговая стена (центр мира (12, 8)).
    const vertical = [point(12, 0), point(12, 16)] as const;
    expect(closedPrimitiveIdsCrossedBySegment(scene, ...vertical)).toEqual([
      circleWall.id,
    ]);
    expect(knifePrimitiveIdsCrossedBySegment(scene, ...vertical)).toEqual([
      circleWall.id,
    ]);
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, ...vertical, { mode: 'window' }),
    ).toEqual([circleWall.id]);

    // Горизонталь y = 3: только отражённый полигон (дырка y 4..6 не задета).
    const horizontal = [point(0, 3), point(24, 3)] as const;
    expect(closedPrimitiveIdsCrossedBySegment(scene, ...horizontal)).toEqual([
      polygon.id,
    ]);
    expect(knifePrimitiveIdsCrossedBySegment(scene, ...horizontal)).toEqual([
      polygon.id,
    ]);
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, ...horizontal, {
        mode: 'window',
      }),
    ).toEqual([polygon.id]);

    // Отрезок целиком в дырке: Window-заливка не задета (evenodd-область),
    // а Split-правило замкнутых (как у v7) считает конец внутри контура.
    const inHole = [point(3.2, 5), point(4.8, 5)] as const;
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, ...inHole, { mode: 'window' }),
    ).toEqual([]);
    expect(closedPrimitiveIdsCrossedBySegment(scene, ...inHole)).toEqual([
      polygon.id,
    ]);
    expect(knifePrimitiveIdsCrossedBySegment(scene, ...inHole)).toEqual([
      polygon.id,
    ]);

    // Замкнутая дуга-заливка под отражением: отрезок через её область.
    const arcTarget = [point(2, 9), point(6, 9)] as const;
    expect(closedPrimitiveIdsCrossedBySegment(scene, ...arcTarget)).toEqual([
      arcFill.id,
    ]);
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, ...arcTarget, {
        mode: 'window',
      }),
    ).toEqual([arcFill.id]);
  });

  it('промах, пустое выделение и невалидный отрезок — ничего не задето', () => {
    const ellipse = ellipsePrimitive({ matrix: ROTATE_30, role: 'water' });
    const rect = rectPrimitive({ matrix: ROTATE_90, role: 'floor' });
    const scene = knifeScene(ellipse, rect);
    const miss = [point(0, 1), point(24, 1)] as const;
    expect(closedPrimitiveIdsCrossedBySegment(scene, ...miss)).toEqual([]);
    expect(knifePrimitiveIdsCrossedBySegment(scene, ...miss)).toEqual([]);
    expect(
      knifePrimitiveIdsCrossedBySegment(scene, ...miss, { mode: 'window' }),
    ).toEqual([]);
    expect(runKnife(ellipse, ...miss)).toBeNull();
    expect(
      runKnife(ellipse, ...miss, { mode: 'window', windowSize: 1 }),
    ).toBeNull();
    expect(windowAt(rect, ...miss, 1)).toBeNull();
    // Пустое выделение и вырожденный/нечисловой отрезок.
    expect(splitClosedPrimitivesByLine(scene, [], ...miss)).toBeNull();
    expect(
      closedPrimitiveIdsCrossedBySegment(scene, point(5, 5), point(5, 5)),
    ).toEqual([]);
    expect(
      knifePrimitiveIdsCrossedBySegment(
        scene,
        { x: Number.NaN, y: 0 },
        point(1, 1),
      ),
    ).toEqual([]);
    // ids, не попавшие в пересечённые, дают null и не меняют сцену.
    expect(
      splitClosedPrimitivesByLine(scene, ['sp_0000000099'], ...miss),
    ).toBeNull();
  });
});

describe('isKnifeEligible: matrix не меняет замкнутость и роль', () => {
  it('заливки, стены, открытые и замкнутые кривые, метка', () => {
    const cases: Array<[string, ScenePrimitive, boolean, boolean]> = [
      [
        'эллипс-заливка',
        ellipsePrimitive({ matrix: ROTATE_30, role: 'water' }),
        true,
        true,
      ],
      [
        'rect-заливка',
        rectPrimitive({ matrix: REFLECT_DIAG, role: 'floor' }),
        true,
        true,
      ],
      [
        'полигон-заливка',
        polygonPrimitive({ matrix: SKEW_X, role: 'hazard' }),
        true,
        true,
      ],
      [
        'эллипс-стена',
        ellipsePrimitive({ matrix: ROTATE_30, role: 'wall' }),
        true,
        true,
      ],
      [
        'открытая дуга-стена',
        arcPrimitive({ matrix: ROTATE_30, role: 'wall' }),
        true,
        true,
      ],
      [
        'открытая дуга-заливка',
        arcPrimitive({ matrix: ROTATE_30, role: 'floor' }),
        false,
        false,
      ],
      [
        'закрытая дуга-заливка',
        arcPrimitive({ matrix: ROTATE_30, closed: true, role: 'floor' }),
        true,
        true,
      ],
      [
        'polyline-стена',
        polylinePrimitive({ matrix: ROTATE_30, role: 'wall' }),
        true,
        true,
      ],
      [
        'polyline-заливка',
        polylinePrimitive({ matrix: ROTATE_30, role: 'floor' }),
        false,
        false,
      ],
      [
        'closed path-заливка',
        {
          ...circlePath('sp_0000000014', 8, 8, 3, { role: 'floor' }),
          matrix: ROTATE_30,
        },
        true,
        true,
      ],
      [
        'closed path-стена',
        {
          ...circlePath('sp_0000000014', 8, 8, 3, { role: 'wall' }),
          matrix: ROTATE_30,
        },
        true,
        true,
      ],
      ['метка', labelPrimitive({ matrix: ROTATE_30 }), false, false],
    ];
    for (const [name, primitive, split, window] of cases) {
      const actual = {
        split: isKnifeEligible(primitive, 'split'),
        window: isKnifeEligible(primitive, 'window'),
      };
      expect(actual, name).toEqual({ split, window });
    }
  });
});

describe('Отмена: strict-сбой не оставляет частичных правок', () => {
  it('разрезаемая часть + дуга с полным эллипсом вне холста → сцена нетронута', () => {
    const rect = rectPrimitive({
      id: RECT_ID,
      matrix: ROTATE_90,
      role: 'floor',
    });
    const arc = arcPrimitive({
      id: ARC_ID,
      cx: 12,
      cy: 8,
      rx: 12,
      ry: 8,
      start: 300,
      end: 420,
      closed: false,
      width: 0.5,
      matrix: [1, 0, 0, 1, -12, 0],
    });
    const scene = knifeScene(rect, arc);
    // rect был бы разрезан первым; дуга делает результат невалидным по strict.
    const split = splitClosedPrimitivesByLine(
      scene,
      [rect.id, arc.id],
      point(2, 8),
      point(14, 8),
    );
    expectKnifeGeometryFailure(split, scene);
    expect(split!.scene.primitives[0]).toBe(rect);
    // Контроль: без дуги тот же разрез проходит.
    expectKnifeOk(
      splitClosedPrimitivesByLine(scene, [rect.id], point(2, 8), point(14, 8)),
    );
    // Window-заливка rect тоже была бы вырезана, но дуга отменяет операцию.
    const window = splitClosedPrimitivesByLine(
      scene,
      [rect.id, arc.id],
      point(9.5, 0),
      point(9.5, 16),
      { mode: 'window', windowSize: 1 },
    );
    expectKnifeGeometryFailure(window, scene);
  });
});

describe('Отмена Split: мировой результат не проходит strict', () => {
  it('трансформированная дуга с полным эллипсом вне холста → geometry failure', () => {
    // Локально полный эллипс в сетке (0..24 × 0..16); сдвиг влево выводит его
    // за холст, но сама дуга остаётся внутри — мировые сегменты проходят
    // границы холста, а строгий `path A` (полный эллипс) — нет.
    const arc = arcPrimitive({
      cx: 12,
      cy: 8,
      rx: 12,
      ry: 8,
      start: 300,
      end: 420,
      closed: false,
      width: 0.5,
      matrix: [1, 0, 0, 1, -12, 0],
    });
    const scene = knifeScene(arc);
    const split = splitClosedPrimitivesByLine(
      scene,
      [arc.id],
      point(2, 8),
      point(14, 8),
    );
    expectKnifeGeometryFailure(split, scene);
  });
});
