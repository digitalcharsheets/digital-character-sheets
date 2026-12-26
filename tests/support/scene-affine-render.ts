import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  toRenderModelFromRecord,
  type SceneMatrix,
  type ScenePathContour,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
  type SceneTokenKind,
} from '@/lib/scene';

import { flatMarkup, primitiveBlock } from './curve-render-shapes';
import { makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: AFFINE RENDER TEST SHAPES ──────────────────────────────────
 * Независимая от `src/lib/scene` арифметика матриц и фикстуры для тестов
 * аффинного рендера. Матрицы собираются здесь же (поворот/масштаб/skew/
 * отражение вокруг точки), чтобы ожидания в тестах не повторяли реализацию
 * `transform.ts`: `tests/unit/scene/scene-transform-matrix.test.ts` проверяет
 * саму математику, а эти тесты — что рендер рисует именно её образ.
 *
 * Только для тестов: в приложении этот модуль не импортируется.
 */

/** Угол в градусах; положительное направление — по часовой в экранных y-вниз. */
export function rotateMatrix(
  degrees: number,
  pivot: ScenePoint = { x: 0, y: 0 },
): SceneMatrix {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return aroundPivot([cos, sin, -sin, cos, 0, 0], pivot);
}

/** Масштаб по осям X/Y; `sx < 0` или `sy < 0` — отражение. */
export function scaleMatrix(
  sx: number,
  sy: number,
  pivot: ScenePoint = { x: 0, y: 0 },
): SceneMatrix {
  return aroundPivot([sx, 0, 0, sy, 0, 0], pivot);
}

/** Наклон по X: `x' = x + tan(α)·y`, `y' = y`. */
export function skewXMatrix(
  degrees: number,
  pivot: ScenePoint = { x: 0, y: 0 },
): SceneMatrix {
  const tangent = Math.tan((degrees * Math.PI) / 180);
  return aroundPivot([1, 0, tangent, 1, 0, 0], pivot);
}

/** Сдвиг мира: `x' = x + dx`, `y' = y + dy`. */
export function translateMatrix(dx: number, dy: number): SceneMatrix {
  return [1, 0, 0, 1, dx, dy];
}

function aroundPivot(linear: SceneMatrix, pivot: ScenePoint): SceneMatrix {
  return multiplyMatrices(
    translateMatrix(pivot.x, pivot.y),
    multiplyMatrices(linear, translateMatrix(-pivot.x, -pivot.y)),
  );
}

/** `left ∘ right`: сначала `right`, затем `left` (однородная матрица 3×3). */
export function multiplyMatrices(
  left: SceneMatrix,
  right: SceneMatrix,
): SceneMatrix {
  // Строки 2×2-части: (a, c) и (b, d); перенос — (e, f).
  const result: SceneMatrix = [0, 0, 0, 0, 0, 0];
  for (let row = 0; row < 2; row += 1) {
    const first = left[row];
    const second = left[row + 2];
    result[row] = first * right[0] + second * right[1];
    result[row + 2] = first * right[2] + second * right[3];
    result[row + 4] = first * right[4] + second * right[5] + left[row + 4];
  }
  return result;
}

/** Независимый образ точки: `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. */
export function imagePoint(matrix: SceneMatrix, point: ScenePoint): ScenePoint {
  const [a, b, c, d, e, f] = matrix;
  return {
    x: a * point.x + c * point.y + e,
    y: b * point.x + d * point.y + f,
  };
}

export function imagePoints(
  matrix: SceneMatrix,
  points: readonly ScenePoint[],
): ScenePoint[] {
  return points.map((point) => imagePoint(matrix, point));
}

/**
 * Разбор SVG `transform` из `rotate`/`translate`/`scale` (другие формы не
 * нужны: рендер подписей обязан обходиться без `matrix`/`skew`). Возвращает
 * матрицу в том же порядке `[a, b, c, d, e, f]`, что и модель.
 */
function parseSvgTransform(transform: string): SceneMatrix {
  let result: SceneMatrix = [1, 0, 0, 1, 0, 0];
  for (const match of transform.matchAll(
    /(rotate|translate|scale)\(([^)]*)\)/gu,
  )) {
    const [name, raw] = [match[1], match[2]];
    const values = raw
      .trim()
      .split(/[\s,]+/u)
      .filter((value) => value.length > 0)
      .map(Number);
    let token: SceneMatrix;
    if (name === 'rotate') {
      const [angle, cx = 0, cy = 0] = values;
      const radians = (angle * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      token = aroundPivot([cos, sin, -sin, cos, 0, 0], { x: cx, y: cy });
    } else if (name === 'translate') {
      token = translateMatrix(values[0], values[1] ?? 0);
    } else {
      token = scaleMatrix(values[0], values[1] ?? values[0]);
    }
    result = multiplyMatrices(result, token);
  }
  return result;
}

/** Модель рендера из примитивов и (опционально) токенов на тестовой сетке. */
export function affineModel(
  primitives: ScenePrimitive[],
  tokens: SceneToken[] = [],
): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ primitives, tokens }));
}

/** Токен для плотной сцены и проверок перекрытий. */
export function affineToken(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 6, max: 10 },
    ...overrides,
  };
}

const DENSE_KINDS: SceneTokenKind[] = ['pc', 'npc', 'enemy'];

/**
 * Плотная сцена для замера: `count` фигур с непустыми матрицами (поворот,
 * масштаб, skew, отражение) по всей сетке 24×16 плюс токены. Возвращает
 * готовую модель рендера; детерминизм — только от `count` и индекса.
 */
export function denseAffineScene(count = 240): {
  model: SceneRenderModel;
  primitiveCount: number;
  tokenCount: number;
} {
  const primes = [0.37, 0.61, 0.83, 0.29, 0.53, 0.71, 0.43, 0.97];
  const primitives: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `sp_D${String(index).padStart(9, '0')}`;
    const col = index % 16;
    const row = Math.floor(index / 16) % 8;
    const x = 1 + col * 1.35;
    const y = 1 + row * 1.7;
    const angle = (index * 37) % 360;
    const pivot = { x: x + 0.8, y: y + 0.6 };
    const kind = index % 6;
    const base = {
      id,
      role: (['floor', 'water', 'wall', 'hazard', 'decor', 'door'] as const)[
        index % 6
      ],
      opacity: 0.55 + (index % 4) * 0.1,
    };
    if (kind === 0) {
      primitives.push({
        ...base,
        kind: 'rect',
        x,
        y,
        w: 1.3,
        h: 0.9,
        matrix: multiplyMatrices(
          translateMatrix(x, y),
          multiplyMatrices(rotateMatrix(angle), scaleMatrix(0.9, 0.7)),
        ),
      });
    } else if (kind === 1) {
      primitives.push({
        ...base,
        kind: 'ellipse',
        cx: pivot.x,
        cy: pivot.y,
        rx: 0.9,
        ry: 0.5,
        matrix: rotateMatrix(angle, pivot),
      });
    } else if (kind === 2) {
      primitives.push({
        ...base,
        kind: 'polygon',
        points: [
          { x: x + 0.2, y: y + 0.2 },
          { x: x + 1.4, y: y + 0.1 },
          { x: x + 1.2, y: y + 1.1 },
          { x: x + 0.1, y: y + 0.9 },
        ],
        holes: [
          [
            { x: x + 0.5, y: y + 0.4 },
            { x: x + 0.9, y: y + 0.35 },
            { x: x + 0.85, y: y + 0.75 },
            { x: x + 0.45, y: y + 0.7 },
          ],
        ],
        matrix: multiplyMatrices(
          rotateMatrix(angle, pivot),
          skewXMatrix(12 + (index % 5) * 3, pivot),
        ),
      });
    } else if (kind === 3) {
      primitives.push({
        ...base,
        kind: 'polyline',
        points: [
          { x, y: y + 0.4 },
          { x: x + 0.7, y: y + 0.1 },
          { x: x + 1.5, y: y + 0.8 },
        ],
        width: 0.2 + (index % 3) * 0.1,
        matrix: rotateMatrix(angle, pivot),
      });
    } else if (kind === 4) {
      primitives.push({
        ...base,
        kind: 'arc',
        cx: pivot.x,
        cy: pivot.y,
        rx: 0.8,
        ry: 0.45,
        start: 12 + (index % 7) * 9,
        end: 160 + (index % 9) * 13,
        closed: index % 2 === 0,
        matrix: multiplyMatrices(
          rotateMatrix(angle, pivot),
          scaleMatrix(1, index % 3 === 0 ? -1 : 1, pivot),
        ),
      });
    } else {
      primitives.push({
        ...base,
        kind: 'path',
        fillRule: 'evenodd',
        contours: [
          {
            closed: true,
            start: { x, y },
            segments: [
              {
                type: 'C',
                c1x: x + 0.5,
                c1y: y - 0.3,
                c2x: x + 1.1,
                c2y: y + 0.2,
                x: x + 1.3,
                y: y + 0.1,
              },
              { type: 'L', x: x + 1.1, y: y + 0.9 },
              { type: 'L', x: x + 0.2, y: y + 0.8 },
            ],
          },
        ],
        matrix: multiplyMatrices(
          rotateMatrix(angle, pivot),
          skewXMatrix(9, pivot),
        ),
      });
    }
    // Подпись к каждой третьей фигуре: мировой якорь, поворот и масштаб.
    if (index % 3 === 0) {
      primitives.push({
        id: `sp_L${String(index).padStart(9, '0')}`,
        kind: 'label',
        x: pivot.x,
        y: pivot.y,
        text: `Метка ${index}`,
        opacity: 1,
        size: 1,
        matrix: multiplyMatrices(
          rotateMatrix(angle, pivot),
          scaleMatrix(0.8 + primes[index % primes.length] * 0.6, 1),
        ),
      });
    }
  }
  const tokenCount = 48;
  const tokens: SceneToken[] = [];
  for (let index = 0; index < tokenCount; index += 1) {
    const col = index % 12;
    const row = Math.floor(index / 12) % 4;
    tokens.push(
      affineToken({
        id: `tk_D${String(index).padStart(4, '0')}`,
        kind: DENSE_KINDS[index % DENSE_KINDS.length],
        label: `Токен ${index}`,
        x: 2 + col * 1.7,
        y: 2 + row * 2.4,
        size: index % 5 === 0 ? 2 : 1,
      }),
    );
  }
  return {
    model: affineModel(primitives, tokens),
    primitiveCount: primitives.length,
    tokenCount,
  };
}

/** Округление координаты так же, как в `contoursToSvgD` (2 знака, без `-0`). */
export function svgNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function svgPair(point: ScenePoint, scale: number): string {
  return `${svgNumber(point.x * scale)} ${svgNumber(point.y * scale)}`;
}

/** `d` замкнутого L-кольца: `M p0 L p1 … L p0 Z` (как у `contoursToSvgD`). */
export function ringD(points: readonly ScenePoint[], scale = 40): string {
  const [first, ...rest] = points;
  return `M ${svgPair(first, scale)} ${rest
    .map((point) => `L ${svgPair(point, scale)}`)
    .join(' ')} L ${svgPair(first, scale)} Z`;
}

/** `d` открытой L-ломаной: `M p0 L p1 …` без `Z`. */
export function lineD(points: readonly ScenePoint[], scale = 40): string {
  const [first, ...rest] = points;
  return `M ${svgPair(first, scale)} ${rest
    .map((point) => `L ${svgPair(point, scale)}`)
    .join(' ')}`;
}

/** `d` одной кубики: `M start C c1 c2 end`. */
export function cubicD(
  start: ScenePoint,
  c1: ScenePoint,
  c2: ScenePoint,
  end: ScenePoint,
  scale = 40,
): string {
  return `M ${svgPair(start, scale)} C ${svgPair(c1, scale)} ${svgPair(
    c2,
    scale,
  )} ${svgPair(end, scale)}`;
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Тег `<text>` с данным содержимым (первый по разметке). */
export function textTagByContent(markup: string, text: string): string {
  const match = new RegExp(
    `<text[^>]*>${escapeForRegExp(text)}</text>`,
    'u',
  ).exec(markup);
  if (!match) throw new Error(`нет <text> с «${text}»`);
  return match[0];
}

/** Значение атрибута в теге (для проверки разметки подписей/путей). */
export function attrValue(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(tag)?.[1];
}

// ─── Фигуры с матрицами для рендер-тестов ──────────────────────────────────

/** Пикселей в клетке viewBox — как `SCENE_CELL_PX`. */
export const AFFINE_CELL = 40;
export const AFFINE_IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];
/** Центр прямоугольника 4…10 × 4…7 — pivot примеров из §5.1. */
export const AFFINE_PIVOT: ScenePoint = { x: 7, y: 5.5 };

type RectP = Extract<ScenePrimitive, { kind: 'rect' }>;
type EllipseP = Extract<ScenePrimitive, { kind: 'ellipse' }>;
type ArcP = Extract<ScenePrimitive, { kind: 'arc' }>;
type PathP = Extract<ScenePrimitive, { kind: 'path' }>;
type PolygonP = Extract<ScenePrimitive, { kind: 'polygon' }>;
type PolylineP = Extract<ScenePrimitive, { kind: 'polyline' }>;
type LabelP = Extract<ScenePrimitive, { kind: 'label' }>;

export function rectShape(
  matrix?: SceneMatrix,
  extra: Partial<RectP> = {},
): RectP {
  return {
    id: 'sp_R',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

export function ellipseShape(
  matrix?: SceneMatrix,
  extra: Partial<EllipseP> = {},
): EllipseP {
  return {
    id: 'sp_E',
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 6,
    cy: 6,
    rx: 3,
    ry: 1,
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

export function arcShape(
  matrix?: SceneMatrix,
  extra: Partial<ArcP> = {},
): ArcP {
  return {
    id: 'sp_A',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 2,
    start: 0,
    end: 180,
    closed: false,
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

export function labelShape(
  matrix?: SceneMatrix,
  extra: Partial<LabelP> = {},
): LabelP {
  return {
    id: 'sp_T',
    kind: 'label',
    x: 10,
    y: 8,
    text: 'Hello',
    opacity: 1,
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

/** Полигон 2…6 × 2…6 с квадратной дыркой 3…5 × 3…5. */
export function polygonShape(
  matrix?: SceneMatrix,
  extra: Partial<PolygonP> = {},
): PolygonP {
  return {
    id: 'sp_P',
    kind: 'polygon',
    role: 'floor',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 6, y: 6 },
      { x: 2, y: 6 },
    ],
    holes: [
      [
        { x: 3, y: 3 },
        { x: 5, y: 3 },
        { x: 5, y: 5 },
        { x: 3, y: 5 },
      ],
    ],
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

/** Ломаная (2;2) → (6;2) → (8;6) по умолчанию. */
export function polylineShape(
  matrix?: SceneMatrix,
  extra: Partial<PolylineP> = {},
): PolylineP {
  return {
    id: 'sp_L',
    kind: 'polyline',
    role: 'water',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 8, y: 6 },
    ],
    ...(matrix ? { matrix } : {}),
    ...extra,
  };
}

/** Открытая кубика `C` от (2;6) к (8;6) с контролем сверху. */
export function cubicPathShape(
  matrix?: SceneMatrix,
  role: 'floor' | 'wall' = 'floor',
): PathP {
  return {
    id: 'sp_C',
    kind: 'path',
    role,
    fillRule: 'evenodd',
    opacity: 1,
    contours: [
      {
        closed: false,
        start: { x: 2, y: 6 },
        segments: [{ type: 'C', c1x: 3, c1y: 2, c2x: 6, c2y: 2, x: 8, y: 6 }],
      },
    ],
    ...(matrix ? { matrix } : {}),
  };
}

/** Замкнутый полукруг диаметром (2;8)–(8;8) с дугой через верх. */
export function arcPathShape(matrix?: SceneMatrix): PathP {
  return {
    id: 'sp_PA',
    kind: 'path',
    role: 'water',
    fillRule: 'evenodd',
    opacity: 1,
    contours: [
      {
        closed: true,
        start: { x: 2, y: 8 },
        segments: [
          {
            type: 'A',
            rx: 3,
            ry: 3,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 8,
            y: 8,
          },
          { type: 'L', x: 2, y: 8 },
        ],
      },
    ],
    ...(matrix ? { matrix } : {}),
  };
}

/** Группа примитива в разметке `SceneSvg` (по `data-primitive-id`). */
export function blockOf(primitive: ScenePrimitive, markup?: string): string {
  return primitiveBlock(markup ?? flatMarkup([primitive]), primitive.id);
}

/** Значение `d` из блока примитива. */
export function dOf(block: string): string {
  return attrValue(block, 'd') ?? '';
}

/** Сверяет разобранный SVG-transform с ожидаемой матрицей (в px кадра). */
export function expectTransform(
  transform: string | undefined,
  expected: SceneMatrix,
): void {
  expect(transform).toBeDefined();
  const actual = parseSvgTransform(transform ?? '');
  actual.forEach((value, index) => {
    expect(value).toBeCloseTo(expected[index], 3);
  });
}

/** Обратная матрица (для проверок «точка лежит на образе»). */
export function invertAffine(matrix: SceneMatrix): SceneMatrix {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}

/** Экран диорамы → мировые клетки (обратная изометрия, независимо от `src/`). */
export function screenToWorld(point: ScenePoint): ScenePoint {
  const sum = point.y / (0.5 * AFFINE_CELL);
  const diff = point.x / (Math.cos(Math.PI / 6) * AFFINE_CELL);
  return { x: (sum + diff) / 2, y: (sum - diff) / 2 };
}

/** Замкнутый квадратный контур `x…x+size` × `y…y+size` из L-сегментов. */
export function squareContour(
  x: number,
  y: number,
  size: number,
): ScenePathContour {
  return {
    closed: true,
    start: { x, y },
    segments: [
      { type: 'L', x: x + size, y },
      { type: 'L', x: x + size, y: y + size },
      { type: 'L', x, y: y + size },
    ],
  };
}

/** Открытая L-ломаная по точкам (start + L до остальных). */
export function openLineContour(
  points: readonly ScenePoint[],
): ScenePathContour {
  const [start, ...rest] = points;
  return {
    closed: false,
    start: { ...start },
    segments: rest.map((point) => ({ type: 'L', x: point.x, y: point.y })),
  };
}

// ─── Диорама: общие фикстуры и проверки ────────────────────────────────────

/** Wall-rect 4…8 × 5…6, который в сценах перекрытий закрывает карточку токена (5;4). */
export const AFFINE_WALL_RECT: RectP = {
  id: 'sp_wall',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  x: 4,
  y: 5,
  w: 4,
  h: 1,

  wallMode: 'line',
};

/** Токен (5;4) под стеной-экраном: закрыт на ~57% в identity-диораме. */
export const AFFINE_OCCLUSION_TOKEN: SceneToken = affineToken({
  id: 'tk_a',
  x: 5,
  y: 4,
});

/** Rect-фигура диорамы с переопределениями и необязательной матрицей. */
export function dioramaRectShape(
  overrides: Partial<RectP> = {},
  matrix?: SceneMatrix,
): RectP {
  return {
    id: 'sp_R90',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...(matrix ? { matrix } : {}),
    ...overrides,
  };
}

/** Рендер `DioramaSvg` из готовой модели (токены и пропсы — как нужно). */
function dioramaSceneMarkup(
  scene: SceneRenderModel,
  props: Record<string, unknown> = {},
): string {
  return renderToStaticMarkup(createElement(DioramaSvg, { scene, ...props }));
}

/** Рендер `DioramaSvg` из примитивов и токенов на тестовой сетке. */
export function affineDioramaMarkup(
  primitives: ScenePrimitive[],
  tokens: SceneToken[] = [],
  props: Record<string, unknown> = {},
): string {
  return dioramaSceneMarkup(affineModel(primitives, tokens), props);
}

/** Верхняя грань стены-объекта (или пусто). */
export function dioramaTopFace(
  wall:
    | { faces: ReadonlyArray<{ kind: string; points: ScenePoint[] }> }
    | undefined,
): ScenePoint[] {
  return wall?.faces.find((face) => face.kind === 'top')?.points ?? [];
}

/** Сверка двух списков экранных точек диорамы. */
export function expectPointsClose(
  actual: readonly ScenePoint[],
  expected: readonly ScenePoint[],
): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((point, index) => {
    expect(actual[index].x).toBeCloseTo(point.x, 5);
    expect(actual[index].y).toBeCloseTo(point.y, 5);
  });
}
