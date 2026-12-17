import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  mergePrimitives,
  subtractFromPrimitives,
  subtractPrimitives,
} from '@/lib/scene';

import {
  circle,
  csgScene,
  expectArcShape,
  expectBooleanCase,
  expectEllipseShape,
  expectOffGrid,
  expectSameGeometry,
  lPath,
  primitivesArea,
  rect,
  requestFor,
  runBooleanOk,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1 (L/A): МАППИНГ, СТИЛЬ И ОБЁРТКИ ──────────────
 * Маппинг результата: off-grid прямые → path L (без снапа), on-grid прямые →
 * polygon, полный осевой круг на 0.5 → ellipse, одиночная дуга + хорда →
 * arc, иначе path A; стиль/роль/подпись/группа — с верхнего операнда,
 * подпись только у крупнейшей части, z-order по площади; результат встаёт на
 * место верхнего операнда, остальные примитивы/токены/порталы не тронуты.
 * Старые обёртки и `canBoolean` дают ту же геометрию.
 */

const PI = Math.PI;

describe('CSG C1: маппинг, стиль, подпись и обёртки', () => {
  it('off-grid прямые (path L): union и difference → path L без снапа к 0.5', () => {
    const left = lPath([
      [2.25, 3.25],
      [5.75, 3.25],
      [5.75, 6.75],
      [2.25, 6.75],
    ]);
    const right = lPath([
      [4.25, 5.25],
      [7.75, 5.25],
      [7.75, 8.75],
      [4.25, 8.75],
    ]);
    const merged = expectBooleanCase(
      csgScene([left, right]),
      requestFor([left, right], 'merge'),
      {
        area: 22.25,
        kinds: ['path'],
        pathContours: [1],
        arcs: 0,
        lines: 8,
        cubes: 0,
      },
    );
    expectOffGrid(merged.results[0]);
    const cut = expectBooleanCase(
      csgScene([left, right]),
      requestFor([left, right], 'subtract'),
      {
        area: 10,
        kinds: ['path'],
        pathContours: [1],
        arcs: 0,
        lines: 6,
      },
    );
    expectOffGrid(cut.results[0]);
  });

  it('стиль, подпись, группа и z-order: верхний задаёт стиль, подпись — у крупнейшей', () => {
    const groupId = 'grp_0123456789';
    const groupRect = rect(2, 11, 3, 2, { groupId });
    const trailRect = rect(15, 11, 3, 2);
    const smallLeft = circle(5, 5, 1);
    const large = circle(11, 5, 2);
    const top = circle(19, 5, 1, {
      role: 'water',
      opacity: 0.5,
      label: 'Метка',
      dash: true,
      dashSpacing: 3,
      groupId,
    });
    const afterRect = rect(20, 11, 3, 2);
    const token = {
      id: 'tk_AAAAAAAAAA',
      kind: 'npc' as const,
      label: 'Страж',
      x: 2,
      y: 2,
      size: 1 as const,
      visible: true,
      showHp: false,
    };
    const portal = {
      id: 'po_AAAAAAAAAA',
      targetSceneId: 'sc_BBBBBBBBBB',
      x: 12,
      y: 2,
      label: 'Выход',
    };
    const scene = csgScene(
      [groupRect, trailRect, smallLeft, large, top, afterRect],
      {
        locationId: 'loc_AAAAAAAAAA',
        tokens: [token],
        portals: [portal],
        visibleToPlayers: true,
      },
    );
    const operands = [smallLeft, large, top];
    const run = runBooleanOk(scene, requestFor(operands, 'merge'));
    // Крупнейшая (r=2) первой; при равной площади — по bbox (левый круг раньше).
    expect(run.results.map((item) => item.kind)).toEqual([
      'ellipse',
      'ellipse',
      'ellipse',
    ]);
    expectEllipseShape(run.results[0], { cx: 11, cy: 5, rx: 2, ry: 2 });
    expectEllipseShape(run.results[1], { cx: 5, cy: 5, rx: 1, ry: 1 });
    expectEllipseShape(run.results[2], { cx: 19, cy: 5, rx: 1, ry: 1 });
    expect(run.results[0].label).toBe('Метка');
    expect(run.results[1].label).toBeUndefined();
    expect(run.results[2].label).toBeUndefined();
    for (const result of run.results) {
      expect(result.role).toBe('water');
      expect(result.opacity).toBe(0.5);
      expect(result.dash).toBe(true);
      expect(result.dashSpacing).toBe(3);
      expect(result.groupId).toBe(groupId);
    }
    // Результат встаёт на место верхнего операнда (он был после trailRect),
    // порядок остальных примитивов сохраняется.
    expect(run.scene.primitives.map((item) => item.id)).toEqual([
      groupRect.id,
      trailRect.id,
      run.results[0].id,
      run.results[1].id,
      run.results[2].id,
      afterRect.id,
    ]);
    // Группа не растворилась: в ней остались groupRect и результат.
    expect(run.scene.tokens).toEqual([token]);
    expect(run.scene.portals).toEqual([portal]);
    expect(run.scene.visibleToPlayers).toBe(true);
    expect(run.scene.locationId).toBe('loc_AAAAAAAAAA');
  });

  it('обёртки: merge/subtract/subtractFrom и canBoolean дают ту же геометрию', () => {
    const circleShape = circle(8, 8, 2);
    const rectShape = rect(8, 6, 4, 4);
    const shapes = [circleShape, rectShape];
    const scene = csgScene(shapes);
    const ids = [circleShape.id, rectShape.id];

    expect(canBoolean(scene, ids)).toBe(true);
    expect(canBoolean(scene, [circleShape.id])).toBe(false);

    const merged = mergePrimitives(scene, [...ids].reverse());
    expect(merged).not.toBeNull();
    const mergedRun = runBooleanOk(scene, { kind: 'merge', ids });
    expectSameGeometry(merged!.primitives, mergedRun.results, 0);

    // База по умолчанию — нижняя выбранная (круг): остаётся левая половина.
    const cutCircle = subtractPrimitives(scene, [...ids].reverse());
    expect(cutCircle).not.toBeNull();
    expect(cutCircle!.primitives).toHaveLength(1);
    expectArcShape(cutCircle!.primitives[0], {
      cx: 8,
      cy: 8,
      rx: 2,
      ry: 2,
      start: 90,
      end: 270,
    });
    expect(primitivesArea(cutCircle!.primitives)).toBeCloseTo(2 * PI, 6);

    // Явная база — прямоугольник: вырез полукруга.
    const cutRect = subtractFromPrimitives(scene, rectShape.id, ids);
    expect(cutRect).not.toBeNull();
    expect(cutRect!.primitives).toHaveLength(1);
    expect(primitivesArea(cutRect!.primitives)).toBeCloseTo(16 - 2 * PI, 6);
  });
});
