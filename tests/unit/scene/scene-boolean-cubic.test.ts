import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  booleanOperation,
  canBoolean,
  countScenePoints,
  groupPrimitives,
  makeEllipse,
  makePath,
  mergePrimitives,
  subtractFromPrimitives,
  subtractPrimitives,
} from '@/lib/scene';

import {
  BLOB_INNER,
  BLOB_SQUARE,
  cubicPath,
  exactShapeArea,
  expectClosedPath,
  hasArcGeometry,
  hasCubicGeometry,
  mixedCurvePath,
  pathSegmentTypes,
  singleClosedPath,
  totalExactArea,
} from '@tests/support/boolean-result-shapes';
import {
  expectValidScene,
  pathArea,
  paths,
  point,
  polygonShapeArea,
  rect,
  sceneWith,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Boolean с кубическими `path` на точном CSG: C×C, C+rect/ellipse, смешанный
 * C+A+L-контур, стиль/группа, ошибки/лимит и пустой результат. Кубики
 * остаются строгими `C` (никакой ломаной/32-угольника), результат проходит
 * strict v7, а площади сверяются с точной формулой Грина и независимым
 * ядром S0.
 */

describe('Boolean: точные C-операции', () => {
  it('C∪C: перекрывающиеся блобы дают path из C, разность — тоже C', () => {
    const first = cubicPath(BLOB_SQUARE, { role: 'water', label: 'Первый' });
    const second = cubicPath(
      [point(5, 4), point(11, 4), point(11, 10), point(5, 10)],
      { role: 'hazard', label: 'Второй' },
    );
    const source = sceneWith(first, second);
    const baseArea = exactShapeArea(first);
    const clipArea = exactShapeArea(second);
    expect(baseArea).toBeCloseTo(49.2, 9);
    expect(clipArea).toBeCloseTo(49.2, 9);

    const merged = mergePrimitives(source, [first.id, second.id])!;
    const union = singleClosedPath(merged);
    expect(union).toMatchObject({ role: 'hazard', label: 'Второй' });
    expect(pathSegmentTypes(union)).toHaveLength(8);
    expect(pathSegmentTypes(union).every((type) => type === 'C')).toBe(true);
    expect(hasArcGeometry(union)).toBe(false);
    const unionArea = exactShapeArea(union);
    expect(unionArea).toBeCloseTo(pathArea(union), 5);
    expect(unionArea).toBeGreaterThan(Math.max(baseArea, clipArea));
    expect(unionArea).toBeLessThan(baseArea + clipArea);
    expectValidScene(merged);

    const result = subtractFromPrimitives(source, first.id, [
      first.id,
      second.id,
    ])!;
    const difference = singleClosedPath(result);
    expect(difference).toMatchObject({ role: 'hazard', label: 'Второй' });
    expect(pathSegmentTypes(difference)).toHaveLength(6);
    expect(pathSegmentTypes(difference).every((type) => type === 'C')).toBe(
      true,
    );
    // A\B = (A∪B)\B: площадь разности = union − clip.
    expect(exactShapeArea(difference)).toBeCloseTo(unionArea - clipArea, 5);
    expect(exactShapeArea(difference)).toBeGreaterThan(0);
    expect(exactShapeArea(difference)).toBeLessThan(baseArea);
    expectValidScene(result);
  });

  it('C∪C: одинаковые блобы не удваивают площадь, разность пуста', () => {
    const first = cubicPath(BLOB_SQUARE, { role: 'water', label: 'A' });
    const second = cubicPath(BLOB_SQUARE, { role: 'hazard', label: 'B' });
    const source = sceneWith(first, second);
    const merged = mergePrimitives(source, [first.id, second.id])!;
    const union = singleClosedPath(merged);
    expect(union).toMatchObject({ role: 'hazard', label: 'B' });
    expect(pathSegmentTypes(union)).toEqual(['C', 'C', 'C', 'C']);
    expect(exactShapeArea(union)).toBeCloseTo(49.2, 7);
    expectValidScene(merged);

    const empty = subtractPrimitives(source, [first.id, second.id]);
    expect(empty).not.toBeNull();
    expect(empty!.primitives).toHaveLength(0);
    expectValidScene(empty!);
    expect(source.primitives).toHaveLength(2);
  });

  it('C∪C: непересекающиеся блобы дают две части, подпись — у первой', () => {
    const first = cubicPath(BLOB_SQUARE, { role: 'water', label: 'A' });
    const second = cubicPath(
      [point(10, 2), point(16, 2), point(16, 8), point(10, 8)],
      { role: 'floor', label: 'B' },
    );
    const merged = mergePrimitives(sceneWith(first, second), [
      first.id,
      second.id,
    ])!;
    expect(merged.primitives).toHaveLength(2);
    const parts = paths(merged).map(expectClosedPath);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(pathSegmentTypes(part)).toEqual(['C', 'C', 'C', 'C']);
      expect(exactShapeArea(part)).toBeCloseTo(49.2, 7);
    }
    // Стиль — с верхнего операнда; площади равны, поэтому порядок решает bbox
    // (левый блоб первым), и подпись достаётся только ему.
    expect(parts[0]).toMatchObject({ role: 'floor', label: 'B' });
    expect(parts[1].label).toBeUndefined();
    expect(totalExactArea(merged)).toBeCloseTo(98.4, 7);
    expectValidScene(merged);
  });

  it('C-заливка внутри прямоугольника: union → polygon, разность → path с C', () => {
    const blob = cubicPath(BLOB_INNER, { role: 'water', label: 'Пятно' });
    const cover = rect(1, 1, 10, 10, 'floor');
    const source = sceneWith(cover, blob);
    const blobArea = exactShapeArea(blob);
    expect(blobArea).toBeCloseTo(328 / 15, 9);

    const merged = mergePrimitives(source, [cover.id, blob.id])!;
    expect(merged.primitives).toHaveLength(1);
    const filled = merged.primitives[0];
    expect(filled).toMatchObject({
      kind: 'polygon',
      role: 'water',
      label: 'Пятно',
    });
    expect(polygonShapeArea(filled)).toBeCloseTo(100, 9);
    expectValidScene(merged);

    const result = subtractFromBase(cover, blob)!;
    const shape = singleClosedPath(result);
    expect(shape).toMatchObject({ role: 'water', label: 'Пятно' });
    expect(shape.contours).toHaveLength(2);
    expect(
      shape.contours.map((contour) =>
        contour.segments.map((segment) => segment.type).join(''),
      ),
    ).toEqual(['LLLL', 'CCCC']);
    expect(hasCubicGeometry(shape)).toBe(true);
    expect(hasArcGeometry(shape)).toBe(false);
    expect(exactShapeArea(shape)).toBeCloseTo(100 - blobArea, 7);
    expect(pathArea(shape)).toBeCloseTo(100 - blobArea, 5);
    expectValidScene(result);

    // База-блоб целиком внутри вырезающего квадрата: пустой результат.
    const empty = subtractFromBase(blob, cover);
    expect(empty).not.toBeNull();
    expect(empty!.primitives).toHaveLength(0);
  });

  it('C-заливка внутри эллипса: union → ellipse, разность → path с A и C', () => {
    const ellipse = makeEllipse(GRID, point(1, 1), point(11, 11), 'floor')!;
    const blob = cubicPath(BLOB_INNER, { role: 'water', label: 'Пятно' });
    const source = sceneWith(ellipse, blob);
    const blobArea = exactShapeArea(blob);
    const ellipseArea = exactShapeArea(ellipse);
    expect(ellipseArea).toBeCloseTo(25 * Math.PI, 8);

    const merged = mergePrimitives(source, [ellipse.id, blob.id])!;
    expect(merged.primitives).toHaveLength(1);
    expect(merged.primitives[0]).toMatchObject({
      kind: 'ellipse',
      role: 'water',
      label: 'Пятно',
      cx: 6,
      cy: 6,
      rx: 5,
      ry: 5,
    });
    expect(exactShapeArea(merged.primitives[0])).toBeCloseTo(ellipseArea, 8);
    expectValidScene(merged);

    const result = subtractFromBase(ellipse, blob)!;
    const shape = singleClosedPath(result);
    expect(shape).toMatchObject({ role: 'water', label: 'Пятно' });
    expect(
      shape.contours.map((contour) =>
        contour.segments.map((segment) => segment.type).join(''),
      ),
    ).toEqual(['AA', 'CCCC']);
    expect(hasArcGeometry(shape)).toBe(true);
    expect(hasCubicGeometry(shape)).toBe(true);
    expect(exactShapeArea(shape)).toBeCloseTo(ellipseArea - blobArea, 7);
    expect(pathArea(shape)).toBeCloseTo(ellipseArea - blobArea, 5);
    expectValidScene(result);
  });

  it('смешанный C+A+L path: rect и круг сохраняют все три вида сегментов', () => {
    const mixed = mixedCurvePath({ role: 'water', label: 'Микс' });
    const block = rect(5, 5, 6, 6, 'hazard');
    const circle = makeEllipse(GRID, point(5, 1), point(11, 7), 'wall')!;
    const mixedArea = exactShapeArea(mixed);
    const circleArea = exactShapeArea(circle);
    // Контур: квадрат 6×6 + полукруг r=3 → 36 + 4.5π; круг r=3 → 9π.
    expect(mixedArea).toBeCloseTo(36 + 4.5 * Math.PI, 8);
    expect(circleArea).toBeCloseTo(9 * Math.PI, 8);

    const withRect = sceneWith(mixed, block);
    const rectRecords = mergePrimitives(withRect, [mixed.id, block.id])!;
    const rectUnion = singleClosedPath(rectRecords);
    expect(rectUnion).toMatchObject({ role: 'hazard' });
    expect(
      pathSegmentTypes(rectUnion).filter((type) => type === 'C'),
    ).toHaveLength(1);
    expect(hasArcGeometry(rectUnion)).toBe(true);
    expect(hasCubicGeometry(rectUnion)).toBe(true);
    expect(pathSegmentTypes(rectUnion)).toContain('L');
    expect(exactShapeArea(rectUnion)).toBeCloseTo(pathArea(rectUnion), 5);
    expect(exactShapeArea(rectUnion)).toBeGreaterThan(mixedArea);
    expect(exactShapeArea(rectUnion)).toBeLessThan(mixedArea + 36);
    expectValidScene(rectRecords);

    const withCircle = sceneWith(mixed, circle);
    const circleRecords = mergePrimitives(withCircle, [mixed.id, circle.id])!;
    const union = singleClosedPath(circleRecords);
    expect(union).toMatchObject({ role: 'wall' });
    expect(hasArcGeometry(union) && hasCubicGeometry(union)).toBe(true);
    expect(pathSegmentTypes(union)).toContain('L');
    const unionArea = exactShapeArea(union);
    expect(unionArea).toBeCloseTo(pathArea(union), 5);
    expect(unionArea).toBeGreaterThan(Math.max(mixedArea, circleArea));
    expect(unionArea).toBeLessThan(mixedArea + circleArea);
    expectValidScene(circleRecords);

    const diff = subtractFromBase(mixed, circle)!;
    const cut = singleClosedPath(diff);
    expect(cut).toMatchObject({ role: 'wall' });
    expect(hasArcGeometry(cut) && hasCubicGeometry(cut)).toBe(true);
    expect(pathSegmentTypes(cut)).toContain('L');
    expect(exactShapeArea(cut)).toBeCloseTo(unionArea - circleArea, 5);
    expect(exactShapeArea(cut)).toBeCloseTo(pathArea(cut), 5);
    expectValidScene(diff);

    // Обратная разность: круг−mixed, площадь = union − mixed.
    const reverse = subtractFromPrimitives(withCircle, circle.id, [
      circle.id,
      mixed.id,
    ])!;
    const rest = singleClosedPath(reverse);
    expect(rest).toMatchObject({ role: 'wall' });
    expect(hasArcGeometry(rest) && hasCubicGeometry(rest)).toBe(true);
    expect(exactShapeArea(rest)).toBeCloseTo(unionArea - mixedArea, 5);
    expectValidScene(reverse);
  });

  it('стиль верхнего C-операнда и группа переносятся на результат', () => {
    const style = {
      role: 'water' as const,
      label: 'Кривая',
      opacity: 0.6,
      dash: true,
      dashSpacing: 2.5,
    };
    const blob = cubicPath(BLOB_SQUARE, style);
    const block = rect(5, 5, 6, 6, 'hazard');
    const source = sceneWith(block, blob);
    const merged = mergePrimitives(source, [block.id, blob.id])!;
    const shape = singleClosedPath(merged);
    expect(shape).toMatchObject(style);
    // Блоб 2…8 (49.2) + квадрат 5…11 (36) − квадрант блоба (12.3).
    expect(exactShapeArea(shape)).toBeCloseTo(72.9, 7);
    expectValidScene(merged);

    // Вычитание из прямоугольника: стиль всё равно с верхнего C-операнда.
    const cut = subtractFromBase(block, blob)!;
    const cutShape = singleClosedPath(cut);
    expect(cutShape).toMatchObject(style);
    // 36 − квадрант блоба 12.3 = 23.7.
    expect(exactShapeArea(cutShape)).toBeCloseTo(23.7, 7);
    expectValidScene(cut);

    // Группа: третий участник остаётся, поэтому результат наследует groupId.
    const third = rect(14, 2, 2, 2, 'floor');
    const triple = groupPrimitives(sceneWith(blob, block, third), [
      blob.id,
      block.id,
      third.id,
    ])!;
    const groupId = triple.primitives.find(
      (primitive) => primitive.id === blob.id,
    )!.groupId;
    expect(groupId).toBeDefined();
    const grouped = mergePrimitives(triple, [blob.id, block.id])!;
    const groupedShape = singleClosedPath(grouped);
    expect(groupedShape.groupId).toBe(groupId);
    expect(groupedShape).toMatchObject({ role: 'hazard' });
    const thirdResult = grouped.primitives.find(
      (primitive) => primitive.id === third.id,
    )!;
    expect(thirdResult.groupId).toBe(groupId);

    // Одиночка в группе: после слияния участников группа растворяется.
    const pair = groupPrimitives(sceneWith(blob, block), [blob.id, block.id])!;
    const pruned = mergePrimitives(pair, [blob.id, block.id])!;
    expect(singleClosedPath(pruned).groupId).toBeUndefined();
  });

  it('C: invalid_operands и limit называют причину и не меняют сцену', () => {
    // Замкнутый, но вырожденный C-контур (нулевая площадь) — не «пустота».
    const flat = cubicPath([point(2, 2), point(5, 2), point(8, 2)], {
      role: 'water',
    });
    const box = rect(1, 1, 4, 4, 'floor');
    const zeroSource = sceneWith(flat, box);
    const beforeZero = JSON.stringify(zeroSource);
    expect(canBoolean(zeroSource, [flat.id, box.id])).toBe(true);
    expect(
      booleanOperation(zeroSource, { kind: 'merge', ids: [flat.id, box.id] }),
    ).toEqual({ ok: false, reason: 'invalid_operands' });
    expect(mergePrimitives(zeroSource, [flat.id, box.id])).toBeNull();
    expect(JSON.stringify(zeroSource)).toBe(beforeZero);

    // Открытая C-кривая — не заливка.
    const open = makePath(GRID, [point(2, 2), point(5, 5), point(8, 2)], {
      role: 'wall',
      closed: false,
    });
    const openSource = sceneWith(open, box);
    expect(canBoolean(openSource, [open.id, box.id])).toBe(false);
    expect(
      booleanOperation(openSource, { kind: 'merge', ids: [open.id, box.id] }),
    ).toEqual({ ok: false, reason: 'invalid_operands' });
    expect(mergePrimitives(openSource, [open.id, box.id])).toBeNull();

    // Лимит: 148 прямоугольников = 592 точки, эллипс+блоб = 8 → сцена ровно
    // 600. Разность даёт path из 2 A + 4 C-дырки = 10 точек, а на результат
    // остаётся 8 → отказ по бюджету, а не обрезанный/упрощённый path.
    const ellipse = makeEllipse(GRID, point(1, 1), point(11, 11), 'floor')!;
    const blob = cubicPath(BLOB_INNER, { role: 'water', label: 'Пятно' });
    let full = sceneWith(ellipse, blob);
    for (let index = 0; index < 148; index += 1) {
      full = addPrimitive(full, rect(0, 0, 1, 1, 'floor'));
    }
    expect(countScenePoints(full.primitives)).toBe(600);
    expectValidScene(full);
    const beforeFull = JSON.stringify(full);
    expect(
      booleanOperation(full, {
        kind: 'subtract',
        ids: [ellipse.id, blob.id],
        baseId: ellipse.id,
      }),
    ).toEqual({ ok: false, reason: 'limit' });
    expect(
      subtractFromPrimitives(full, ellipse.id, [ellipse.id, blob.id]),
    ).toBeNull();
    expect(JSON.stringify(full)).toBe(beforeFull);
  });

  it('C: пустое вычитание легально — сцена без операндов и createdIds', () => {
    const blob = cubicPath(BLOB_INNER, { role: 'water', label: 'Пятно' });
    const cover = rect(1, 1, 10, 10, 'floor');
    const source = sceneWith(blob, cover);
    const result = booleanOperation(source, {
      kind: 'subtract',
      ids: [blob.id, cover.id],
      baseId: blob.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.createdIds).toEqual([]);
    expect(result.scene.primitives).toHaveLength(0);
    expectValidScene(result.scene);

    // Обёртка на пустом результате отдаёт сцену, а не null.
    const wrapped = subtractPrimitives(source, [blob.id, cover.id]);
    expect(wrapped).not.toBeNull();
    expect(wrapped!.primitives).toHaveLength(0);
    expectValidScene(wrapped!);
    expect(source.primitives).toHaveLength(2);
  });
});
