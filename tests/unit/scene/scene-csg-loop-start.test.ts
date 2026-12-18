import { describe, expect, it } from 'vitest';

import {
  booleanOperation,
  toCurveContours,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: CSG LOOP START ─────────────────────────────────────────────
 * Канонический старт петли результата: лексикографически минимальная
 * вершина контура. Одиночная замкнутая C-петля при маппинге делится пополам
 * (v7 требует ≥2 сегментов); середина кубика может оказаться левее исходного
 * старта, поэтому после деления петля обязана повернуться к минимальной
 * вершине. Без этого результат зависел бы от того, где S0 начал сборку петли,
 * а `expectCanonicalStarts`/детерминизм по порядку операндов ломались.
 */

function loopStart(primitive: ScenePathPrimitive): ScenePoint {
  const starts = primitive.contours.map((contour) => contour.start);
  return [...starts].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x))[0];
}

/** Минимальная вершина контура: старт и концы всех сегментов. */
function minVertex(contour: ScenePathPrimitive['contours'][number]) {
  let best = contour.start;
  for (const segment of contour.segments) {
    const end = { x: segment.x, y: segment.y };
    if (end.x < best.x || (end.x === best.x && end.y < best.y)) best = end;
  }
  return best;
}

function expectCanonicalStarts(primitive: ScenePathPrimitive): void {
  for (const contour of primitive.contours) {
    expect(contour.start).toEqual(minVertex(contour));
  }
}

function onlyPath(primitives: readonly ScenePrimitive[]): ScenePathPrimitive {
  const paths = primitives.filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
  expect(paths).toHaveLength(1);
  return paths[0];
}

const RECT_ID = 'sp_AAAAAAAAAA';
const FIG8_ID = 'sp_BBBBBBBBBB';
const TEARDROP_ID = 'sp_CCCCCCCCCC';

function rectScene(...extra: ScenePrimitive[]): SceneRecord {
  const rect: ScenePrimitive = {
    id: RECT_ID,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 8,
    h: 8,
  };
  return makeTestScene({ primitives: [rect, ...extra] });
}

/** Figure-8 из одной замкнутой C-петли: две петли, обе из точки (8,8). */
function figureEight(): ScenePathPrimitive {
  return {
    id: FIG8_ID,
    kind: 'path',
    role: 'water',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [
      {
        closed: true,
        start: { x: 8, y: 8 },
        segments: [
          { type: 'C', c1x: 4, c1y: 4, c2x: 4, c2y: 12, x: 8, y: 8 },
          { type: 'C', c1x: 12, c1y: 4, c2x: 12, c2y: 12, x: 8, y: 8 },
        ],
      },
    ],
  };
}

/** Одна замкнутая C-петля («капля»): середина (5,6) левее старта (8,6). */
function teardrop(): ScenePathPrimitive {
  return {
    id: TEARDROP_ID,
    kind: 'path',
    role: 'water',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [
      {
        closed: true,
        start: { x: 8, y: 6 },
        segments: [{ type: 'C', c1x: 4, c1y: 0, c2x: 4, c2y: 12, x: 8, y: 6 }],
      },
    ],
  };
}

describe('канонический старт петель с C', () => {
  it('одиночная замкнутая C-петля после деления стартует с минимальной вершины', () => {
    const scene = rectScene(teardrop());
    const result = booleanOperation(scene, {
      kind: 'subtract',
      ids: [RECT_ID, TEARDROP_ID],
      baseId: RECT_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const path = onlyPath(result.scene.primitives);
    // Квадрат минус C-петля: внешний L-контур квадрата + C-дырка, чья
    // одиночная петля делится пополам: старт — середина (5,6), а не (8,6).
    expect(path.contours).toHaveLength(2);
    const hole = path.contours.find((contour) =>
      contour.segments.every((segment) => segment.type === 'C'),
    );
    expect(hole).toBeDefined();
    expect(hole!.segments.length).toBeGreaterThanOrEqual(2);
    expect(hole!.start).toEqual({ x: 5, y: 6 });
    expectCanonicalStarts(path);
    // Контур замкнут: последний конец совпадает со стартом.
    const last = hole!.segments.at(-1)!;
    expect({ x: last.x, y: last.y }).toEqual(hole!.start);
    expect(toCurveContours(path).length).toBe(2);
  });

  it('figure-8: старт каждой петли — минимальная вершина, включая (5,8)', () => {
    const scene = rectScene(figureEight());
    const result = booleanOperation(scene, {
      kind: 'subtract',
      ids: [RECT_ID, FIG8_ID],
      baseId: RECT_ID,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const path = onlyPath(result.scene.primitives);
    // Квадрат минус figure-8: контур квадрата + две C-петли-дырки.
    expect(path.contours).toHaveLength(3);
    expectCanonicalStarts(path);
    const starts = path.contours.map((contour) => contour.start);
    expect(starts).toContainEqual({ x: 5, y: 8 });
    expect(starts).toContainEqual({ x: 8, y: 8 });
    // Левый старт — минимальная вершина своей петли (5,8), не точка сборки (8,8).
    expect(loopStart(path)).toEqual({ x: 4, y: 4 });
  });

  it('порядок операндов не меняет канонический старт', () => {
    const scene = rectScene(figureEight());
    const forward = booleanOperation(scene, {
      kind: 'subtract',
      ids: [RECT_ID, FIG8_ID],
      baseId: RECT_ID,
    });
    const reversed = booleanOperation(scene, {
      kind: 'subtract',
      ids: [FIG8_ID, RECT_ID],
      baseId: RECT_ID,
    });
    expect(forward.ok && reversed.ok).toBe(true);
    if (!forward.ok || !reversed.ok) return;
    const first = onlyPath(forward.scene.primitives);
    const second = onlyPath(reversed.scene.primitives);
    expect(second.contours.map((contour) => contour.start)).toEqual(
      first.contours.map((contour) => contour.start),
    );
    expectCanonicalStarts(second);
  });
});
