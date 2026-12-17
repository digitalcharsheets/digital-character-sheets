import { describe, expect, it } from 'vitest';

import {
  makePath,
  splitClosedPrimitivesByLine,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  circlePath,
  cubic,
  expectValidScene,
  line,
  pathPrimitive,
  pathSegments,
  point,
  rectContour,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: CURVED PATHS FILLS ────────────────────────────
 * Замкнутые кривые-заливки под Split: v7 `path` с `C` (de Casteljau) и `A`
 * (по углу), `arc` closed (дуга + хорда). Кубики и дуги остаются собой,
 * край разреза — прямая; дырки и несколько частей сохраняются; открытые
 * контуры `path` не теряются; стиль/подпись/группа/`width` наследуются.
 * Касание, прямая вдоль ребра/хорды и промах — no-op (`null`).
 */

function cut(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive),
    [primitive.id],
    a,
    b,
  );
}

function createdPaths(
  result: SplitClosedPrimitivesResult,
): ScenePathPrimitive[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter(
    (primitive): primitive is ScenePathPrimitive =>
      primitive.kind === 'path' && created.has(primitive.id),
  );
}

function typesOf(segments: readonly ScenePathSegment[]): string[] {
  return segments.map((segment) => segment.type);
}

/** C-контур из makePath (Catmull-Rom) как готовая геометрия v7. */
function catmullContour(points: ScenePoint[]): ScenePathContour {
  return makePath(GRID, points, { role: 'water', closed: true }).contours[0];
}

describe('split: замкнутый path с кубиками и дырками', () => {
  it('кольцо (L-внешний + C-дырка) режется на два замкнутых path, дырка остаётся C', () => {
    const hole: ScenePathContour = {
      closed: true,
      start: point(7, 7),
      segments: [
        cubic(7.5, 7, 7.5, 7.2, 8, 7.2),
        cubic(8.5, 7.2, 8.5, 7, 9, 7),
        cubic(9, 7.8, 8.5, 8, 8, 8),
        cubic(7.5, 8, 7, 7.8, 7, 7),
      ],
    };
    const ring = pathPrimitive(
      'sp_0000000020',
      [rectContour(2, 2, 10, 10), hole],
      {
        role: 'water',
        label: 'Кольцо',
        opacity: 0.7,
        dash: true,
        dashSpacing: 3,
        groupId: 'grp_0000000001',
      },
    );
    const result = cut(ring, point(4, 0), point(4, 14))!;
    expect(result).not.toBeNull();
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    // Положительная сторона x<4 (левая часть) первая, без дырки.
    const [left, right] = parts;
    expect(left.contours).toHaveLength(1);
    expect(left.label).toBeUndefined();
    expect(right.contours).toHaveLength(2);
    expect(right.label).toBe('Кольцо');
    for (const part of parts) {
      expect(part.kind).toBe('path');
      expect(part.role).toBe('water');
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(part.groupId).toBe('grp_0000000001');
      expect(part.contours.every((contour) => contour.closed)).toBe(true);
      // Край разреза — прямые L, дуг нет.
      expect(typesOf(pathSegments(part))).not.toContain('A');
    }
    // Дырка осталась кубической (de Casteljau не тронул C).
    const rightHole = right.contours[1];
    expect(rightHole.segments).toHaveLength(4);
    expect(rightHole.segments.every((segment) => segment.type === 'C')).toBe(
      true,
    );
    // Левый кусок — прямоугольник [2,4]×[2,12] с прямым краем разреза.
    const leftBounds = left.contours[0];
    const leftXs = [
      leftBounds.start.x,
      ...leftBounds.segments.map((segment) => segment.x),
    ];
    expect(Math.min(...leftXs)).toBeCloseTo(2, 9);
    expect(Math.max(...leftXs)).toBeCloseTo(4, 9);
    expectValidScene(result.scene);
  });

  it('path с кубиками: Split делит C через de Casteljau, а не ломаной', () => {
    const path: ScenePathPrimitive = {
      ...makePath(GRID, [point(3, 3), point(9, 3), point(9, 9), point(3, 9)], {
        role: 'hazard',
        closed: true,
        label: 'Топь',
      }),
      id: 'sp_0000000021',
    };
    const result = cut(path, point(6, 0), point(6, 12))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    expect(parts.filter((part) => part.label === 'Топь')).toHaveLength(1);
    // Положительная сторона x<6 первая (левая половина).
    expect(parts[0].label).toBe('Топь');
    const xsOf = (part: ScenePathPrimitive): number[] => [
      part.contours[0].start.x,
      ...pathSegments(part).map((segment) => segment.x),
    ];
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      const segments = pathSegments(part);
      expect(segments.some((segment) => segment.type === 'C')).toBe(true);
      expect(segments.some((segment) => segment.type === 'L')).toBe(true);
      expect(segments.some((segment) => segment.type === 'A')).toBe(false);
      // Конец разреза — точная точка на прямой x=6 (y≈2.25 и 9.75).
      expect(xsOf(part).some((x) => Math.abs(x - 6) < 1e-9)).toBe(true);
    }
    // Левый кусок [3,6], правый [6,9]: прямая x=6 делит фигуру пополам.
    expect(Math.min(...xsOf(parts[0]))).toBeCloseTo(3, 9);
    expect(Math.max(...xsOf(parts[0]))).toBeCloseTo(6, 9);
    expect(Math.min(...xsOf(parts[1]))).toBeCloseTo(6, 9);
    expect(Math.max(...xsOf(parts[1]))).toBeCloseTo(9, 9);
    expectValidScene(result.scene);
  });

  it('несколько частей и разные типы: C-петля и A-круг в одном path режутся вместе', () => {
    const loop = catmullContour([
      point(3, 3),
      point(7, 3),
      point(7, 7),
      point(3, 7),
    ]);
    const circle = circlePath('sp_0000000022', 17, 5, 3, { role: 'water' });
    const multi = pathPrimitive('sp_0000000023', [loop, circle.contours[0]], {
      role: 'water',
      label: 'Две зоны',
    });
    // Горизонталь y=5 проходит через обе фигуры: 2 части с C и 2 с A.
    const result = cut(multi, point(0, 5), point(24, 5))!;
    expect(result).not.toBeNull();
    const parts = createdPaths(result);
    expect(parts).toHaveLength(4);
    const cParts = parts.filter((part) =>
      pathSegments(part).some((segment) => segment.type === 'C'),
    );
    const aParts = parts.filter((part) =>
      pathSegments(part).some((segment) => segment.type === 'A'),
    );
    expect(cParts).toHaveLength(2);
    expect(aParts).toHaveLength(2);
    // Каждый C-кусок содержит только C и L (край разреза), каждый A-кусок —
    // строгие A и L; polygon-блоков нет.
    for (const part of cParts) {
      expect(typesOf(pathSegments(part))).not.toContain('A');
      expect(part.contours.every((contour) => contour.closed)).toBe(true);
    }
    for (const part of aParts) {
      const types = typesOf(pathSegments(part));
      expect(types).toContain('A');
      expect(types).toContain('L');
      expect(types).not.toContain('C');
    }
    // Подпись ровно у одной части.
    expect(parts.filter((part) => part.label === 'Две зоны')).toHaveLength(1);
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValidScene(result.scene);
  });

  it('открытый контур в path сохраняется при разрезе заливки и остаётся открытым', () => {
    const openContour: ScenePathContour = {
      closed: false,
      start: point(12, 3),
      segments: [cubic(13, 3, 15, 3, 16, 3)],
    };
    const mixed = pathPrimitive(
      'sp_0000000024',
      [rectContour(2, 2, 8, 8), openContour],
      { role: 'decor', label: 'Смесь' },
    );
    const result = cut(mixed, point(6, 0), point(6, 12))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    // Открытая обводка прикреплена к первой части и не потеряна.
    expect(parts[0].contours).toHaveLength(2);
    expect(parts[1].contours).toHaveLength(1);
    const open = parts[0].contours.find((contour) => !contour.closed)!;
    expect(open.segments).toHaveLength(1);
    expect(open.segments[0].type).toBe('C');
    expect(pathSegments(parts[0]).filter((s) => s.type === 'C')).toHaveLength(
      1,
    );
    expect(parts[1].contours[0].closed).toBe(true);
    expect(parts[0].label).toBe('Смесь');
    expectValidScene(result.scene);
  });
});

describe('split: path с дугами A', () => {
  it('круг из двух дуг режется на два замкнутых path с A и прямым краем', () => {
    const circle = circlePath('sp_0000000025', 8, 8, 3, {
      role: 'water',
      label: 'Круг',
      width: 0.4,
    });
    const result = cut(circle, point(8, 0), point(8, 16))!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    const [left, right] = parts;
    expect(left.contours).toHaveLength(1);
    expect(left.contours[0].closed).toBe(true);
    // Левая (положительная) половина: дуга + прямая хорда разреза.
    expect(typesOf(pathSegments(left))).toEqual(['A', 'L']);
    expect(typesOf(pathSegments(right))).toEqual(['A', 'L']);
    // Дуги строгие, радиуса 3, большие? Полукруг — малая дуга (largeArc=false).
    for (const part of parts) {
      const arc = pathSegments(part)[0];
      expect(arc.type).toBe('A');
      if (arc.type === 'A') {
        expect(arc.rx).toBe(3);
        expect(arc.ry).toBe(3);
        expect(arc.largeArc).toBe(false);
        expect(arc.rotation).toBe(0);
      }
      expect(part.role).toBe('water');
      expect(part.width).toBe(0.4);
    }
    // Равные половины — подпись у первой.
    expect(left.label).toBe('Круг');
    expect(right.label).toBeUndefined();
    // Габариты: левая x 5..8, правая 8..11, обе y 5..11.
    expect(left.contours[0].start.x).toBeCloseTo(8, 9);
    expect(left.contours[0].start.y).toBeCloseTo(5, 9);
    expect(pathSegments(left)[0].x).toBeCloseTo(8, 9);
    expect(pathSegments(left)[0].y).toBeCloseTo(11, 9);
    expect(pathSegments(right)[0].x).toBeCloseTo(8, 9);
    expect(pathSegments(right)[0].y).toBeCloseTo(5, 9);
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'arc'),
    ).toBe(false);
    expectValidScene(result.scene);
  });

  it('прямая вдоль хорды/ребра и касание — no-op', () => {
    // Квадрат-заливка path: прямая вдоль верхнего ребра ничего не режет.
    const square = pathPrimitive('sp_0000000026', [rectContour(2, 2, 8, 8)], {
      role: 'floor',
    });
    expect(cut(square, point(0, 2), point(16, 2))).toBeNull();
    expect(cut(square, point(0, 2), point(0, 16))).toBeNull();
    expect(cut(square, point(0, 0), point(16, 0))).toBeNull();
    // Открытый path-не-стена не режется.
    const open = pathPrimitive(
      'sp_0000000027',
      [{ closed: false, start: point(3, 12), segments: [line(9, 12)] }],
      { role: 'decor' },
    );
    expect(cut(open, point(6, 0), point(6, 14))).toBeNull();
    // Пустой ids.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(square),
        [],
        point(6, 0),
        point(6, 12),
      ),
    ).toBeNull();
  });
});
