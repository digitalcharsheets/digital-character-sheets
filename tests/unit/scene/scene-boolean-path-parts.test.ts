import { describe, expect, it } from 'vitest';

import { mergePrimitives, subtractFromPrimitives } from '@/lib/scene';

import {
  expectPathResult,
  expectValidScene,
  lPath,
  pathArea,
  paths,
  point,
  rect,
  sceneWith,
  totalPathArea,
} from '@tests/support/curve-ops-shapes';

/**
 * Временный Boolean для v7-`path`: части и дырки. Одна связная часть — один
 * `path` (off-grid `L`-контуры), дырки — внутренние контуры, подпись — только
 * у крупнейшей части; z-order и стиль — как у старых операндов.
 */

describe('временный Boolean: части и дырки v7 path', () => {
  it('несколько частей — отдельные path; подпись у крупнейшей, off-grid L', () => {
    const base = rect(2, 2, 12, 8, 'floor');
    // Полоса 5.2…6.4 насквозь: режет базу на левую (3.2×8) и правую (7.6×8).
    const strip = lPath(
      [[point(5.2, 0.5), point(6.4, 0.5), point(6.4, 11.5), point(5.2, 11.5)]],
      { role: 'water', label: 'Щель', dash: true, dashSpacing: 3 },
    );
    const unrelated = rect(16, 1, 2, 2, 'water');
    const source = sceneWith(unrelated, base, strip);
    const result = subtractFromPrimitives(source, base.id, [
      base.id,
      strip.id,
    ])!;
    expect(result.primitives).toHaveLength(3);
    // Чужая фигура остаётся на месте, результаты — на месте верхнего операнда.
    expect(result.primitives[0].id).toBe(unrelated.id);
    const parts = paths(result).map(expectPathResult);
    expect(parts).toHaveLength(2);
    expect(
      parts.every((part) => part.id !== base.id && part.id !== strip.id),
    ).toBe(true);
    for (const part of parts) {
      expect(part).toMatchObject({ role: 'water', dash: true, dashSpacing: 3 });
      expect(part.contours).toHaveLength(1);
    }
    // 12×8 − 1.2×8 = 86.4; части 3.2×8 = 25.6 и 7.6×8 = 60.8.
    expect(totalPathArea(result)).toBeCloseTo(86.4, 6);
    const largest = parts[0];
    const smaller = parts[1];
    expect(pathArea(largest)).toBeCloseTo(60.8, 6);
    expect(pathArea(smaller)).toBeCloseTo(25.6, 6);
    // Подпись — только у крупнейшей части.
    expect(largest.label).toBe('Щель');
    expect(smaller.label).toBeUndefined();
    // Результат off-grid: координаты не кратны 0.5.
    const coordinates = parts
      .flatMap((part) =>
        part.contours.flatMap((contour) =>
          contour.segments.map((segment) =>
            segment.type === 'L' ? [segment.x, segment.y] : [],
          ),
        ),
      )
      .flat();
    expect(
      coordinates.some(
        (value) => Math.abs(value * 2 - Math.round(value * 2)) > 1e-9,
      ),
    ).toBe(true);
    expectValidScene(result);
  });

  it('evenodd-дырка в операнде сохраняется при объединении и вычитании', () => {
    const outer = [point(2, 2), point(10, 2), point(10, 10), point(2, 10)];
    const hole = [point(4, 4), point(8, 4), point(8, 8), point(4, 8)];
    const ring = lPath([outer, hole], { role: 'water', label: 'Озеро' });
    // Кольцо 8×8 − 4×4 = 48; отдельный квадрат 2×2 = 4.
    const RECT = rect(12, 2, 2, 2, 'floor');
    const merged = mergePrimitives(sceneWith(RECT, ring), [RECT.id, ring.id])!;
    const mergedParts = paths(merged).map(expectPathResult);
    expect(mergedParts).toHaveLength(2);
    expect(totalPathArea(merged)).toBeCloseTo(52, 6);
    // Крупнейшая часть — кольцо: внешний контур + дырка; подпись у неё.
    const mergedRing = mergedParts[0];
    expect(mergedRing.contours).toHaveLength(2);
    expect(pathArea(mergedRing)).toBeCloseTo(48, 6);
    expect(mergedRing.label).toBe('Озеро');
    expect(mergedParts[1].label).toBeUndefined();
    expectValidScene(merged);

    // Вычитание прямоугольника внутри дырки ничего не меняет: 48.
    const insideHole = rect(5, 5, 2, 2, 'floor');
    const untouched = subtractFromPrimitives(
      sceneWith(ring, insideHole),
      ring.id,
      [ring.id, insideHole.id],
    )!;
    const untouchedParts = paths(untouched).map(expectPathResult);
    expect(untouchedParts).toHaveLength(1);
    expect(untouchedParts[0].contours).toHaveLength(2);
    expect(pathArea(untouchedParts[0])).toBeCloseTo(48, 6);

    // Вырез у правой стенки открывает дырку наружу: 48 − 2×2 = 44, один контур.
    const cut = rect(8, 4, 2, 2, 'floor');
    const opened = subtractFromPrimitives(sceneWith(ring, cut), ring.id, [
      ring.id,
      cut.id,
    ])!;
    const openedParts = paths(opened).map(expectPathResult);
    expect(openedParts).toHaveLength(1);
    expect(openedParts[0].contours).toHaveLength(1);
    expect(pathArea(openedParts[0])).toBeCloseTo(44, 6);
    expectValidScene(opened);
  });
});
