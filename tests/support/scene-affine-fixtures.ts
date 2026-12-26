import type {
  SceneArcPrimitive,
  SceneLabelPrimitive,
  SceneMatrix,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitive,
  SceneWallMode,
} from '@/lib/scene';

interface PrimitiveBaseOverrides {
  id?: string;
  role?: 'floor' | 'wall' | 'door' | 'water' | 'hazard' | 'decor';
  opacity?: number;
  matrix?: SceneMatrix;
  groupId?: string;
  dash?: boolean;
  dashSpacing?: number;
  label?: string;
  wallMode?: SceneWallMode;
}

type RectOverrides = PrimitiveBaseOverrides & {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};

type EllipseOverrides = PrimitiveBaseOverrides & {
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
};

type PolygonOverrides = PrimitiveBaseOverrides & {
  points?: ScenePoint[];
  holes?: ScenePoint[][];
};

type PolylineOverrides = PrimitiveBaseOverrides & {
  points?: ScenePoint[];
  width?: number;
};

/**
 * Общие матрицы и фигуры для аффинных unit-тестов (`scene-affine-*`). Все
 * матрицы подобраны так, что мировой образ базовых фигур (rect 4..10 × 4..7,
 * ellipse/arc 5..11 × 5..11, path 2..11 × 3..6, polygon 2..8 × 2..6, label в
 * (2, 2)) лежит в холсте 24×16 — иначе strict-разбор справедливо откажет.
 */

export const IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];
/** Поворот на 30° вокруг (7, 16): базовые фигуры остаются в холсте. */
export const ROTATE_30: SceneMatrix = [
  0.866025, 0.5, -0.5, 0.866025, 8.937822, -1.356406,
];
/** Поворот на 90° вокруг (7, 8). */
export const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 15, 1];
/** Поворот на 180° вокруг (7, 5.5). */
export const ROTATE_180: SceneMatrix = [-1, 0, 0, -1, 14, 11];
export const SCALE_UNIFORM: SceneMatrix = [1.25, 0, 0, 1.25, 0, 0];
export const SCALE_NONUNIFORM: SceneMatrix = [2, 0, 0, 0.5, 0, 0];
/** Наклон по X: x' = x + 0.5·y. */
export const SKEW_X: SceneMatrix = [1, 0, 0.5, 1, 0, 0];
/** Отражение по X с переносом: x' = 12 − x. */
export const REFLECT_X: SceneMatrix = [-1, 0, 0, 1, 12, 0];
/** Отражение относительно y = x. */
export const REFLECT_DIAG: SceneMatrix = [0, 1, 1, 0, 0, 0];

export const MATRIX_CASES: ReadonlyArray<readonly [string, SceneMatrix]> = [
  ['поворот 30°', ROTATE_30],
  ['поворот 90°', ROTATE_90],
  ['поворот 180°', ROTATE_180],
  ['равномерный масштаб 1.25', SCALE_UNIFORM],
  ['неравномерный масштаб 2×0.5', SCALE_NONUNIFORM],
  ['skew X 0.5', SKEW_X],
  ['отражение по X', REFLECT_X],
  ['отражение по диагонали', REFLECT_DIAG],
];

export function rectPrimitive(overrides: RectOverrides = {}): ScenePrimitive {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...overrides,
  };
}

export function ellipsePrimitive(
  overrides: EllipseOverrides = {},
): ScenePrimitive {
  return {
    id: 'sp_0000000002',
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 3,
    ...overrides,
  };
}

export function arcPrimitive(
  overrides: Partial<SceneArcPrimitive> = {},
): SceneArcPrimitive {
  return {
    id: 'sp_0000000003',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 4,
    ry: 2,
    start: 30,
    end: 200,
    closed: false,
    width: 0.5,
    ...overrides,
  };
}

export function pathPrimitive(
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return {
    id: 'sp_0000000004',
    kind: 'path',
    role: 'floor',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [
      {
        closed: false,
        start: { x: 2, y: 6 },
        segments: [
          { type: 'L', x: 8, y: 6 },
          { type: 'C', c1x: 8.5, c1y: 3, c2x: 10, c2y: 3, x: 11, y: 6 },
        ],
      },
    ],
    ...overrides,
  };
}

export function polygonPrimitive(
  overrides: PolygonOverrides = {},
): ScenePrimitive {
  return {
    id: 'sp_0000000005',
    kind: 'polygon',
    role: 'hazard',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ],
    holes: [
      [
        { x: 4, y: 3 },
        { x: 6, y: 3 },
        { x: 6, y: 5 },
        { x: 4, y: 5 },
      ],
    ],
    ...overrides,
  };
}

export function polylinePrimitive(
  overrides: PolylineOverrides = {},
): ScenePrimitive {
  return {
    id: 'sp_0000000006',
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 8, y: 6 },
    ],
    width: 0.4,
    ...overrides,
  };
}

export function labelPrimitive(
  overrides: Partial<SceneLabelPrimitive> = {},
): SceneLabelPrimitive {
  return {
    id: 'sp_0000000007',
    kind: 'label',
    x: 2,
    y: 2,
    text: 'Зона',
    opacity: 1,
    ...overrides,
  };
}

/** Все семь видов с одной и той же матрицей. */
export function allAffineKinds(matrix: SceneMatrix): ScenePrimitive[] {
  return [
    rectPrimitive({ matrix }),
    ellipsePrimitive({ matrix }),
    arcPrimitive({ matrix }),
    pathPrimitive({ matrix }),
    polygonPrimitive({ matrix }),
    polylinePrimitive({ matrix }),
    labelPrimitive({ matrix }),
  ];
}

/** Точка локальной дуги `C + R(rotation)·(rx·cos θ, ry·sin θ)`; углы — радианы. */
export function arcPoint(
  arc: { cx: number; cy: number; rx: number; ry: number; rotation: number },
  angle: number,
): ScenePoint {
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const localX = arc.rx * Math.cos(angle);
  const localY = arc.ry * Math.sin(angle);
  return {
    x: arc.cx + localX * cosR - localY * sinR,
    y: arc.cy + localX * sinR + localY * cosR,
  };
}

/**
 * Ожидаемая точка мирового образа дуги на доле `u`:
 * при положительном обходе образа (`det·sweep ≥ 0`) параметр идёт от
 * локального начала к концу, при отрицательном — от конца к началу.
 */
export function expectedWorldArcPoint(
  local: { cx: number; cy: number; rx: number; ry: number; rotation: number },
  start: number,
  end: number,
  matrix: SceneMatrix,
  u: number,
): ScenePoint {
  const det = matrix[0] * matrix[3] - matrix[1] * matrix[2];
  const forward = det * (end - start) >= 0;
  const from = forward ? start : end;
  const to = forward ? end : start;
  const localPoint = arcPoint(local, from + (to - from) * u);
  const [a, b, c, d, e, f] = matrix;
  return {
    x: a * localPoint.x + c * localPoint.y + e,
    y: b * localPoint.x + d * localPoint.y + f,
  };
}

export const DEG = Math.PI / 180;

/**
 * `arc` и `path A`, у которых видимая дуга в холсте 24×16, а полный эллипс
 * образа — нет (центр (22, 8), r=4 → x до 26). Валидатор проверяет видимый
 * AABB, а move bounds — полный эллипс: удобная пара для проверки разницы.
 */
export function arcActualInsideFullOutside(): SceneArcPrimitive {
  return arcPrimitive({
    cx: 8,
    cy: 8,
    rx: 4,
    ry: 4,
    start: 180,
    end: 270,
    matrix: [1, 0, 0, 1, 14, 0],
  });
}

export function pathArcActualInsideFullOutside(): ScenePathPrimitive {
  return pathPrimitive({
    contours: [
      {
        closed: false,
        start: { x: 4, y: 8 },
        segments: [
          {
            type: 'A',
            rx: 4,
            ry: 4,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 8,
            y: 4,
          },
        ],
      },
    ],
    matrix: [1, 0, 0, 1, 14, 0],
  });
}
