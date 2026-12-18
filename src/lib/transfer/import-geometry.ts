import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: IMPORT GEOMETRY SNAP ───────────────────────────────────────
 * Нормализация геометрии импортируемой сцены к сетке 0.5. Portable-бэкапы,
 * созданные до точной проверки шага, могли содержать координаты вне сетки;
 * строгий PATCH таких сцен отвечал `400` и импорт терял сцену
 * (`scene_restore_failed`). Правила применяются только к контенту импорта:
 * обычный PATCH/API остаётся строгим, порталы проверяются как раньше.
 *
 * Эллипс проверяется по углам габаритной рамки: законные четвертные
 * `cx/cy/rx/ry` (рамка уже на 0.5) сохраняются без изменений, а не-сеточная
 * рамка округляется к 0.5 и пересобирается в `cx/rx/cy/ry`. Старый v6 `path`
 * (до миграции в v7 ещё с `points`/`closed`) снапится по опорным точкам,
 * `closed`, `width` и `groupId` остаются как есть. Точная геометрия v7 —
 * `arc` и `path` с `contours` (сегменты L/C/A) — не снапится: это допустимые
 * off-grid значения.
 *
 * Сцена v8: при активной (не identity) `matrix` локальную геометрию снапить
 * и клампить нельзя — матрица отображает её в мир, и снап сдвинул бы фигуру
 * в мире. Такие примитивы возвращаются как есть; невалидную матрицу или
 * off-grid локальную геометрию отклонит строгий PATCH с понятной ошибкой, а
 * не тихий снап. Явная identity эквивалентна отсутствию поля и сохраняет
 * прежний снап. Остальные поля (id, порядок, роли, opacity, dash,
 * manualVitals, initiative) не меняются.
 */

const STEP = 0.5;
const MIN_EXTENT = 1;

/**
 * Активная matrix: поле есть и после округления до 1e-6 это не identity.
 * Невалидная форма тоже считается активной: её отклонит PATCH, а не снап.
 */
function hasActiveMatrix(primitive: ScenePrimitive): boolean {
  const raw = (primitive as { matrix?: unknown }).matrix;
  if (raw === undefined) return false;
  if (!Array.isArray(raw) || raw.length !== 6) return true;
  if (
    !raw.every((value) => typeof value === 'number' && Number.isFinite(value))
  ) {
    return true;
  }
  const rounded = raw.map((value) => {
    const result = Math.round(value * 1e6) / 1e6;
    return Object.is(result, -0) ? 0 : result;
  });
  return !(
    rounded[0] === 1 &&
    rounded[1] === 0 &&
    rounded[2] === 0 &&
    rounded[3] === 1 &&
    rounded[4] === 0 &&
    rounded[5] === 0
  );
}

function snap(value: number): number {
  return Math.round(value / STEP) * STEP + 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isHalfStep(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value * 2);
}

function normalizePoint(point: ScenePoint, grid: SceneGrid): ScenePoint {
  return {
    ...point,
    x: clamp(snap(point.x), 0, grid.cols),
    y: clamp(snap(point.y), 0, grid.rows),
  };
}

/**
 * Рамка эллипса по одной оси: края округляются к 0.5 и прижимаются к сетке;
 * минимальный диаметр — клетка (rx/ry ≥ 0.5). Если рамка схлопнулась или
 * вышла за край, расширяем её внутрь сетки: вправо/вниз, а у правого/нижнего
 * края — влево/вверх.
 */
function snapFrame(
  center: number,
  radius: number,
  max: number,
): { start: number; end: number } {
  let start = clamp(snap(center - radius), 0, max);
  let end = clamp(snap(center + radius), 0, max);
  if (end - start < MIN_EXTENT) {
    if (start + MIN_EXTENT <= max) {
      end = start + MIN_EXTENT;
    } else {
      start = Math.max(0, end - MIN_EXTENT);
    }
  }
  return { start, end };
}

/**
 * Опорные точки старого v6 `path` (`points`/`closed`) из импортируемого файла;
 * у v7-контура (`contours`) их нет — такая геометрия точная и не снапится.
 */
function legacyPathPoints(primitive: ScenePrimitive): ScenePoint[] | null {
  if (primitive.kind !== 'path' || !('points' in primitive)) return null;
  const points = (primitive as unknown as { points?: unknown }).points;
  return Array.isArray(points) ? (points as ScenePoint[]) : null;
}

function normalizePrimitive(
  primitive: ScenePrimitive,
  grid: SceneGrid,
): ScenePrimitive {
  // Снап локальной геометрии изменил бы мир под матрицей; фигуру не трогаем.
  if (hasActiveMatrix(primitive)) return primitive;
  switch (primitive.kind) {
    case 'label':
      return {
        ...primitive,
        x: clamp(snap(primitive.x), 0, grid.cols),
        y: clamp(snap(primitive.y), 0, grid.rows),
      };
    case 'rect': {
      const w = clamp(snap(primitive.w), STEP, grid.cols);
      const h = clamp(snap(primitive.h), STEP, grid.rows);
      return {
        ...primitive,
        x: clamp(snap(primitive.x), 0, grid.cols - w),
        y: clamp(snap(primitive.y), 0, grid.rows - h),
        w,
        h,
      };
    }
    case 'ellipse': {
      const left = primitive.cx - primitive.rx;
      const right = primitive.cx + primitive.rx;
      const top = primitive.cy - primitive.ry;
      const bottom = primitive.cy + primitive.ry;
      const alreadyOnGrid =
        isHalfStep(left) &&
        isHalfStep(right) &&
        isHalfStep(top) &&
        isHalfStep(bottom) &&
        primitive.rx >= STEP &&
        primitive.ry >= STEP &&
        left >= 0 &&
        right <= grid.cols &&
        top >= 0 &&
        bottom <= grid.rows;
      if (alreadyOnGrid) return { ...primitive };
      const horizontal = snapFrame(primitive.cx, primitive.rx, grid.cols);
      const vertical = snapFrame(primitive.cy, primitive.ry, grid.rows);
      return {
        ...primitive,
        cx: (horizontal.start + horizontal.end) / 2,
        rx: (horizontal.end - horizontal.start) / 2,
        cy: (vertical.start + vertical.end) / 2,
        ry: (vertical.end - vertical.start) / 2,
      };
    }
    case 'polygon':
      return {
        ...primitive,
        points: primitive.points.map((point) => normalizePoint(point, grid)),
        ...(primitive.holes === undefined
          ? {}
          : {
              holes: primitive.holes.map((ring) =>
                ring.map((point) => normalizePoint(point, grid)),
              ),
            }),
      };
    case 'polyline':
      return {
        ...primitive,
        points: primitive.points.map((point) => normalizePoint(point, grid)),
      };
    case 'arc':
      // Дуга v7 параметрическая и точная: радиусы/углы/центр не снапятся.
      return primitive;
    case 'path': {
      const points = legacyPathPoints(primitive);
      // v7-контур (L/C/A) — точная геометрия; трогать её нельзя.
      if (!points) return primitive;
      // Старый v6-path: опорные точки — те же узлы сетки, что у ломаной;
      // замкнутость, толщина и членство в группе сохраняются как есть.
      return {
        ...primitive,
        points: points.map((point) => normalizePoint(point, grid)),
      } as unknown as ScenePrimitive;
    }
  }
}

function normalizeToken(token: SceneToken, grid: SceneGrid): SceneToken {
  return {
    ...token,
    x: clamp(snap(token.x), 0, Math.max(0, grid.cols - token.size)),
    y: clamp(snap(token.y), 0, Math.max(0, grid.rows - token.size)),
  };
}

/** Нормализовать геометрию сцены перед импортным PATCH; вход не мутируется. */
export function normalizeImportedGeometry(
  grid: SceneGrid,
  primitives: readonly ScenePrimitive[],
  tokens: readonly SceneToken[],
): { primitives: ScenePrimitive[]; tokens: SceneToken[] } {
  return {
    primitives: primitives.map((primitive) =>
      normalizePrimitive(primitive, grid),
    ),
    tokens: tokens.map((token) => normalizeToken(token, grid)),
  };
}
