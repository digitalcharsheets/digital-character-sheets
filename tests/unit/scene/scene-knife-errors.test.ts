import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  makeEllipse,
  makeRect,
  splitClosedPrimitivesByLine,
  type ScenePoint,
  type SceneRecord,
  type SceneShapePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcPrimitive,
  circlePath,
  cubic,
  line,
  pathPrimitive,
  point,
  rectContour,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: FAILURE AND CANCELLATION ─────────────────────
 * No-op (`null`) и геометрический сбой (`failure: 'geometry'`) — разные
 * исходы. При сбое ядра/вырожденном входе операция отменяется ЦЕЛИКОМ:
 * сцена возвращается нетронутой (тот же объект, без частичных разрезов),
 * `createdIds`/`cutIds` пусты, UI показывает отдельный тост. Здесь же
 * проверяется, что `{ ok: false }` ядра (`splitRegionByLine`/`booleanCurved`)
 * действительно приводит к отмене, а не к «ничего не пересечено».
 */

const controls = vi.hoisted(() => ({
  failSplitRegion: false,
  failBoolean: false,
}));

// Подменяем только два выхода ядра: остальное — настоящее (адаптеры, длины,
// пересечения), поэтому сбой инжектится точечно, как ошибка геометрии.
vi.mock('@/lib/scene/ops/curve', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/scene/ops/curve')>();
  return {
    ...actual,
    splitRegionByLine: (
      ...args: Parameters<typeof actual.splitRegionByLine>
    ) =>
      controls.failSplitRegion
        ? { ok: false as const, reason: 'numeric' as const }
        : actual.splitRegionByLine(...args),
    booleanCurved: (...args: Parameters<typeof actual.booleanCurved>) =>
      controls.failBoolean
        ? { ok: false as const, reason: 'numeric' as const }
        : actual.booleanCurved(...args),
  };
});

beforeEach(() => {
  controls.failSplitRegion = false;
  controls.failBoolean = false;
});

function expectFailure(
  result: SplitClosedPrimitivesResult | null,
  source: SceneRecord,
): void {
  expect(result).not.toBeNull();
  const failed = result!;
  expect(failed.failure).toBe('geometry');
  expect(failed.createdIds).toEqual([]);
  expect(failed.cutIds).toEqual([]);
  // Сцена — исходная, без частичных записей и новых id.
  expect(failed.scene).toBe(source);
  expect(failed.scene).toEqual(source);
}

/** Замкнутая заливка-path с NaN в контрольной точке кубики. */
function brokenFillPath(): SceneShapePrimitive {
  return pathPrimitive(
    'sp_0000000010',
    [
      {
        closed: true,
        start: point(2, 2),
        segments: [cubic(Number.NaN, 3, 4, 4, 6, 5), line(6, 6), line(2, 6)],
      },
    ],
    { role: 'water', label: 'Битая' },
  );
}

/** Открытая стена-path с NaN в контрольной точке кубики. */
function brokenOpenWall(): SceneShapePrimitive {
  return pathPrimitive(
    'sp_0000000011',
    [
      {
        closed: false,
        start: point(2, 12),
        segments: [cubic(Number.NaN, 12, 4, 12, 6, 12), line(10, 12)],
      },
    ],
    { role: 'wall', width: 0.4 },
  );
}

/** Замкнутая стена-path с NaN в контрольной точке кубики. */
function brokenClosedWall(): SceneShapePrimitive {
  return pathPrimitive(
    'sp_0000000012',
    [
      {
        closed: true,
        start: point(3, 3),
        segments: [cubic(Number.NaN, 3, 6, 3, 9, 3), line(9, 9), line(3, 9)],
      },
    ],
    { role: 'wall' },
  );
}

const FLOOR: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(8, 8), 'floor')!,
  id: 'sp_0000000001',
  label: 'Пол',
};

function splitSelected(
  scene: SceneRecord,
  ids: string[],
  a: ScenePoint,
  b: ScenePoint,
  options: { mode?: 'split' | 'window'; windowSize?: number } = {},
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(scene, ids, a, b, options);
}

describe('геометрический сбой: отмена всей операции', () => {
  it('Split path-заливки с NaN в C: failure: geometry, сцена не изменилась', () => {
    const broken = brokenFillPath();
    const source = sceneWith(broken);
    const before = JSON.stringify(source);
    const result = splitSelected(
      source,
      [broken.id],
      point(6, 0),
      point(6, 12),
    );
    expectFailure(result, source);
    expect(JSON.stringify(source)).toBe(before);
    // Никаких новых примитивов в сцене результата.
    expect(result!.scene.primitives).toHaveLength(1);
    expect(result!.scene.primitives[0]).toEqual(broken);
  });

  it('валидная фигура в том же проходе тоже не режется: частичных разрезов нет', () => {
    const broken = brokenFillPath();
    // Валидный пол стоит ПЕРВЫМ: его разрез уже посчитан, но при сбое
    // следующей фигуры отменяется весь проход.
    const source = sceneWith(FLOOR, broken);
    const before = JSON.stringify(source);
    const result = splitSelected(
      source,
      [FLOOR.id, broken.id],
      point(6, 0),
      point(6, 12),
    );
    expectFailure(result, source);
    expect(JSON.stringify(source)).toBe(before);
    expect(result!.scene.primitives).toHaveLength(2);
    expect(result!.scene.primitives[0]).toEqual(FLOOR);
    expect(result!.scene.primitives[1]).toEqual(broken);
  });

  it('Split замкнутой и открытой path-стен с NaN в C: failure, сцена та же', () => {
    const closedWall = brokenClosedWall();
    const closedSource = sceneWith(closedWall);
    expectFailure(
      splitSelected(closedSource, [closedWall.id], point(6, 0), point(6, 12)),
      closedSource,
    );
    const openWall = brokenOpenWall();
    const openSource = sceneWith(openWall);
    expectFailure(
      splitSelected(openSource, [openWall.id], point(6, 0), point(6, 14)),
      openSource,
    );
  });

  it('Split закрытой arc-заливки и замкнутой path-стены: {ok:false} ядра → отмена', () => {
    const arcFill = arcPrimitive(
      'sp_0000000013',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, role: 'water', label: 'Купол' },
    );
    const arcSource = sceneWith(arcFill);
    controls.failSplitRegion = true;
    expectFailure(
      splitSelected(arcSource, [arcFill.id], point(8, 0), point(8, 16)),
      arcSource,
    );
    // Та же операция без сбоя ядра проходит (флаг действительно управляет).
    controls.failSplitRegion = false;
    const ok = splitSelected(
      arcSource,
      [arcFill.id],
      point(8, 0),
      point(8, 16),
    );
    expect(ok).not.toBeNull();
    expect(ok!.failure).toBeUndefined();
    expect(ok!.createdIds).toHaveLength(2);
  });

  it('Window по заливке: сбой booleanCurved → failure, сцена не изменилась', () => {
    const ellipse: SceneShapePrimitive = {
      ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
      id: 'sp_0000000014',
      label: 'Озеро',
    };
    const circle = circlePath('sp_0000000015', 8, 8, 3, {
      role: 'water',
      label: 'Круг',
    });
    const source = sceneWith(ellipse, circle);
    const before = JSON.stringify(source);
    controls.failBoolean = true;
    expectFailure(
      splitSelected(source, [ellipse.id], point(0, 8), point(16, 8), {
        mode: 'window',
        windowSize: 2,
      }),
      source,
    );
    expectFailure(
      splitSelected(source, [circle.id], point(0, 8), point(16, 8), {
        mode: 'window',
        windowSize: 2,
      }),
      source,
    );
    expect(JSON.stringify(source)).toBe(before);
    // Без сбоя то же «Окно» режет заливки.
    controls.failBoolean = false;
    const ok = splitSelected(
      source,
      [ellipse.id, circle.id],
      point(0, 8),
      point(16, 8),
      {
        mode: 'window',
        windowSize: 2,
      },
    );
    expect(ok).not.toBeNull();
    expect(ok!.failure).toBeUndefined();
    expect(ok!.cutIds).toEqual([ellipse.id, circle.id]);
  });

  it('Window по L/A-заливке при сбое S0 отменяется целиком; C-заливка не тронута', () => {
    const path = pathPrimitive(
      'sp_0000000016',
      [
        {
          closed: true,
          start: point(4, 4),
          segments: [
            cubic(5, 4, 7, 4, 8, 4),
            cubic(11, 4, 12, 7, 12, 8),
            cubic(12, 11, 9, 12, 8, 12),
            cubic(5, 12, 4, 9, 4, 8),
            cubic(4, 5, 4, 4, 4, 4),
          ],
        },
      ],
      { role: 'hazard', label: 'Топь' },
    );
    // C-заливка уплотняется и вычитается polygon-clipping, без booleanCurved,
    // поэтому отмену проверяем на L/A-заливке, где S0 вызывается; C-сосед
    // должен остаться нетронутым.
    const lFill = pathPrimitive('sp_0000000017', [rectContour(2, 2, 8, 8)], {
      role: 'hazard',
      label: 'Площадка',
    });
    const source = sceneWith(path, lFill);
    controls.failBoolean = true;
    expectFailure(
      splitSelected(source, [lFill.id], point(0, 6), point(16, 6), {
        mode: 'window',
        windowSize: 1,
      }),
      source,
    );
    // C-заливка при этом не пострадала: сцена та же.
    expect(source.primitives).toHaveLength(2);
    expect(source.primitives[0]).toEqual(path);
  });

  it('вырожденный вход (NaN/совпавшие концы) — no-op null, а не failure', () => {
    const source = sceneWith(FLOOR);
    expect(
      splitSelected(source, [FLOOR.id], point(6, 6), point(6, 6)),
    ).toBeNull();
    expect(
      splitSelected(source, [FLOOR.id], point(Number.NaN, 0), point(6, 12)),
    ).toBeNull();
    expect(splitSelected(source, [], point(6, 0), point(6, 12))).toBeNull();
    // Промах — тоже null.
    expect(
      splitSelected(source, [FLOOR.id], point(12, 0), point(12, 12)),
    ).toBeNull();
  });

  it('успешный результат не несёт поле failure и меняет сцену', () => {
    const source = sceneWith(FLOOR);
    const result = splitSelected(
      source,
      [FLOOR.id],
      point(6, 0),
      point(6, 16),
    )!;
    expect(result).not.toBeNull();
    expect(result.failure).toBeUndefined();
    expect(result.cutIds).toEqual([FLOOR.id]);
    expect(result.createdIds).toHaveLength(2);
    expect(result.scene).not.toBe(source);
  });
});
