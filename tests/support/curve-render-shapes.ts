import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  booleanCurved,
  curveComponentsArea,
  dioramaObjects,
  makePath,
  segmentEnd,
  segmentStart,
  toCurveRegion,
  toRenderModelFromRecord,
  type CurveContour,
  type DioramaWallObject,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID as TEST_GRID } from './scene-fixtures';
import {
  arcPrimitive,
  arcSeg,
  line,
  pathPrimitive,
  point,
  polygonContour,
  type PathExtra,
} from './scene-knife-curves';

/**
 * ─── LANDMARK: CURVE RENDER TEST SHAPES ───────────────────────────────────
 * Общие фикстуры и хелперы тестов рендера/геометрии v7-кривых: L-контуры и
 * `path`-примитивы, кривые «Кривой» через `makePath`, дуги `arc`, кольца с
 * дыркой, а также обёртки над `SceneSvg`/`DioramaSvg` и разбором разметки.
 * Вынесены в support, чтобы тестовые файлы не дублировали boilerplate
 * (dedupe:check) и не расходились в ожиданиях. Только для тестов.
 *
 * Низкоуровневые конструкторы сегментов (`line`, `arcSeg`, `arcPrimitive`,
 * `pathPrimitive`) переиспользуются из `scene-knife-curves.ts`.
 */

export {
  arcPrimitive,
  pathPrimitive,
  polygonContour,
} from './scene-knife-curves';
export { arcSeg, line, point } from './scene-knife-curves';

/** L-контур: start = первая точка, L до остальных; closed — с неявным замыканием. */
export function lContour(
  points: readonly ScenePoint[],
  closed = true,
): ScenePathContour {
  if (closed) return polygonContour(points);
  const [start, ...rest] = points;
  return {
    closed: false,
    start: { ...start },
    segments: rest.map((end) => line(end.x, end.y)),
  };
}

/** Контур из произвольных сегментов (L/C/A) с явным стартом. */
export function contourOf(
  start: ScenePoint,
  segments: ScenePathSegment[],
  closed = false,
): ScenePathContour {
  return { closed, start, segments };
}

/** v7-`path` с заданным id и стилем (по умолчанию — вода-заливка). */
export function pathOf(
  id: string,
  contours: ScenePathContour[],
  extra: PathExtra = {},
): ScenePathPrimitive {
  return pathPrimitive(id, contours, { role: 'water', ...extra });
}

/** v7-`path` из L-контуров; id фиксирован для предсказуемых `data-primitive-id`. */
export function lPath(
  contours: ScenePathContour[],
  overrides: PathExtra = {},
): ScenePathPrimitive {
  return pathOf('sp_LLLLLLLLLL', contours, overrides);
}

/** Опорные точки квадрата 4×4 (1;1)…(5;5) и прямой (1;1)→(9;1). */
export const SQUARE_POINTS: ScenePoint[] = [
  point(1, 1),
  point(5, 1),
  point(5, 5),
  point(1, 5),
];
export const STRAIGHT_POINTS: ScenePoint[] = [point(1, 1), point(9, 1)];

/**
 * Кривая «Кривой»: тот же путь, что строит `makePath` (Catmull-Rom → C), с
 * фиксированным id, чтобы тесты могли сравнивать разметку и сэмплы.
 */
export function curvePathThrough(
  points: ScenePoint[],
  closed: boolean,
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return {
    ...makePath(TEST_GRID, points, { role: 'wall', closed }),
    id: 'sp_AAAAAAAAAA',
    ...overrides,
  };
}

/** Открытая/замкнутая кривая «Кривой» с фиксированными id и ролью. */
export function openCurvePath(
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return curvePathThrough(
    [point(1, 1), point(5, 1), point(9, 5)],
    false,
    overrides,
  );
}

export function closedCurvePath(
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return curvePathThrough(SQUARE_POINTS, true, {
    id: 'sp_BBBBBBBBBB',
    role: 'water',
    ...overrides,
  });
}

/** Кольцо с дыркой (дажеodd) и отдельная открытая ломаная рядом. */
export const RING_OUTER = lContour([
  point(0, 0),
  point(10, 0),
  point(10, 10),
  point(0, 10),
]);
export const RING_HOLE = lContour([
  point(3, 3),
  point(7, 3),
  point(7, 7),
  point(3, 7),
]);
export const RING_OPEN = lContour([point(12, 0), point(14, 2)], false);
export const RING_WITH_HOLE: ScenePathContour[] = [RING_OUTER, RING_HOLE];

const ARC_GEOMETRY = { cx: 8, cy: 8, rx: 3, ry: 2, start: 0, end: 180 };

/** Дуги вокруг (8;8), rx=3, ry=2, 0…180°: open/closed, стена/пол/вода. */
export const ARC_OPEN_WALL = arcPrimitive('sp_0000000007', ARC_GEOMETRY);
export const ARC_CLOSED_WALL = arcPrimitive('sp_0000000008', ARC_GEOMETRY, {
  closed: true,
});
export const ARC_CLOSED_FLOOR = arcPrimitive('sp_0000000009', ARC_GEOMETRY, {
  closed: true,
  role: 'floor',
});
export const ARC_OPEN_WATER = arcPrimitive('sp_0000000010', ARC_GEOMETRY, {
  role: 'water',
});

/** Замкнутый контур-полукруг: A (2;2)→(8;2) радиусом 3 и хорда L назад. */
export function halfDiscPath(
  id: string,
  role: ScenePrimitiveRole,
): ScenePathPrimitive {
  return pathPrimitive(
    id,
    [
      contourOf(
        point(2, 2),
        [arcSeg(8, 2, { rx: 3, ry: 3 }), line(2, 2)],
        true,
      ),
    ],
    { role },
  );
}

export const ARC_IN_PATH = halfDiscPath('sp_0000000013', 'hazard');
export const PATH_A = halfDiscPath('sp_PATHA00001', 'water');

/** Стена из трёх контуров `path`: квадрат, дырка и открытая ломаная. */
export const MULTI_WALL = pathPrimitive(
  'sp_0000000011',
  [
    polygonContour([point(1, 1), point(5, 1), point(5, 5), point(1, 5)]),
    polygonContour([point(2, 2), point(4, 2), point(4, 4), point(2, 4)]),
    lContour([point(6, 6), point(8, 6)], false),
  ],
  { role: 'wall' },
);

/** Кольцо на полу (два замкнутых контура, evenodd). */
export const DONUT_FLOOR = pathPrimitive(
  'sp_0000000012',
  [
    polygonContour([point(2, 2), point(10, 2), point(10, 10), point(2, 10)]),
    polygonContour([point(4, 4), point(8, 4), point(8, 8), point(4, 8)]),
  ],
  { role: 'water' },
);

/** Кольцо-вода для плоской карты (id и координаты под ожидания разметки). */
export const DONUT_PATH = pathPrimitive(
  'sp_DONUT00001',
  [
    polygonContour([point(1, 1), point(9, 1), point(9, 9), point(1, 9)]),
    polygonContour([point(3, 3), point(7, 3), point(7, 7), point(3, 7)]),
  ],
  { role: 'water' },
);

/** Смешанный `path`: замкнутый квадрат-пол и открытая ломаная. */
export const MIXED_PATH = pathPrimitive(
  'sp_MIXED00001',
  [
    polygonContour([point(1, 1), point(5, 1), point(5, 5), point(1, 5)]),
    lContour([point(7, 2), point(11, 2), point(11, 6)], false),
  ],
  { role: 'floor' },
);
/**
 * Проверка стыковки контура: каждый сегмент начинается там, где кончился
 * предыдущий; у замкнутого — и последний приходит в первый.
 */
export function expectContourConnected(contour: CurveContour): void {
  const { segments } = contour;
  expect(segments.length).toBeGreaterThan(0);
  for (let index = 0; index < segments.length; index += 1) {
    if (!contour.closed && index === segments.length - 1) break;
    const end = segmentEnd(segments[index]);
    const start = segmentStart(segments[(index + 1) % segments.length]);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(1e-12);
  }
}

/**
 * Площадь заливки примитива через union ядра: заодно сверяет, что регион
 * не изменился при разбиении/сборке (area == сумма компонент).
 */
export function primitiveUnionArea(primitive: ScenePrimitive): number {
  const region = toCurveRegion(primitive);
  expect(region).not.toBeNull();
  const result = booleanCurved('union', region!, { contours: [] });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(
    Math.abs(result.area - curveComponentsArea(result.components)),
  ).toBeLessThan(1e-9);
  return result.area;
}

/** Модель рендера из набора примитивов на тестовой сетке 24×16. */
export function modelFor(primitives: ScenePrimitive[] = []): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ primitives }));
}

/** Плоская карта/скос: `SceneSvg` из примитивов (опционально с выделением). */
export function flatMarkup(
  primitives: ScenePrimitive[],
  view: 'flat' | 'skew' = 'flat',
  selectedPrimitiveIds?: string[],
): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, {
      scene: modelFor(primitives),
      view,
      selectedPrimitiveIds,
    }),
  );
}

/** Диорама: `DioramaSvg` из примитивов. */
export function dioramaMarkup(primitives: ScenePrimitive[]): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: modelFor(primitives) }),
  );
}

/** Фрагмент разметки от маркера до закрывающего `</g>` его группы. */
export function groupBlock(markup: string, marker: string): string {
  const start = markup.indexOf(marker);
  if (start < 0) throw new Error(`маркер ${marker} не найден в разметке`);
  const end = markup.indexOf('</g>', start);
  if (end < 0) throw new Error(`группа ${marker} не закрыта`);
  return markup.slice(start, end + 4);
}

/** Группа примитива по `data-primitive-id`. */
export function primitiveBlock(markup: string, id: string): string {
  return groupBlock(markup, `data-primitive-id="${id}"`);
}

/** Слой разметки по `data-layer`: от его начала до следующего слоя. */
export function layerMarkup(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  if (start < 0) throw new Error(`слой ${name} не найден`);
  const end = markup.indexOf('data-layer="', start + 1);
  return markup.slice(start, end === -1 ? undefined : end);
}

/** Все значения `d` в порядке разметки. */
export function dValues(markup: string): string[] {
  return [...markup.matchAll(/ d="([^"]*)"/gu)].map((match) => match[1]);
}

/** Первое значение `d` (для разметки с одним `<path>`). */
export function firstPathD(markup: string): string {
  const [first] = dValues(markup);
  if (first === undefined) throw new Error('path d не найден');
  return first;
}

/** Стены диорамы (без стендиков) для проверки экструзии. */
export function wallObjectsOf(scene: SceneRenderModel): DioramaWallObject[] {
  return dioramaObjects(scene).filter(
    (object): object is DioramaWallObject => object.kind === 'wall',
  );
}
